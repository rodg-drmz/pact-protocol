import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {afterEach,describe,it,expect,vi} from "vitest";
import {core,DEFAULT_PROTOCOL_PARAMETERS,DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,MeshWallet,type UTxO} from "@meshsdk/core";
import {Demeter} from "./demeter.js";
import {hasBundledBlueprint} from "./contract.js";
import {Pilot,walletAddress} from "./preprod.js";

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
describe("Preprod interface",()=>{
  it("only sends the key as a Demeter header and scopes the lookup", async()=>{
    const http=vi.fn(async()=>Response.json({id:1,result:[{transaction:{id:"aa"},index:1,
      address:"a",value:{ada:{lovelace:123},abc:{"":1}},datum:"d87980"}]}));
    vi.stubGlobal("fetch",http);
    const d=new Demeter("preprod","private-example");
    const outputs=await d.fetchAddressUTxOs("a","abc");
    expect(outputs[0].output.plutusData).toBe("d87980");
    expect(http).toHaveBeenCalledWith("https://cardano-preprod-v6.ogmios-m1.dmtr.host",
      expect.objectContaining({headers:expect.objectContaining({"dmtr-api-key":"private-example"}),
      body:expect.stringContaining('"addresses":["a"]')}));
    expect(JSON.stringify(d)).not.toContain("private-example");
  });
  it("uses Ogmios submission and never retries an ambiguous result", async()=>{
    const http=vi.fn().mockResolvedValueOnce(Response.json({id:1,result:{transaction:{id:"abc"}}}))
      .mockRejectedValueOnce(new Error("timeout"));
    vi.stubGlobal("fetch",http);
    const d=new Demeter("preprod","private-example");
    expect(await d.submitTx("1234")).toBe("abc");
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({
      jsonrpc:"2.0",method:"submitTransaction",id:1,params:{transaction:{cbor:"1234"}}
    });
    await expect(d.submitTx("5678")).rejects.toThrow("timeout");
    expect(http).toHaveBeenCalledTimes(2);
  });
  it("rejects mainnet change addresses and missing configuration",()=>{
    expect(()=>walletAddress("61"+"ab".repeat(28))).toThrow();
    expect(()=>new Demeter("preprod","")).toThrow();
  });
  it.runIf(hasBundledBlueprint())("builds and witnesses Settings, sessions, deposits, settlement and recovery offline",async()=>{
    // Real Mesh serialization, local evaluation and disposable signatures. This stub
    // only models spent/unspent outputs, not consensus or public network acceptance.
    const dir=mkdtempSync(join(tmpdir(),"pledge-test-"));
    try{
      vi.useFakeTimers({toFake:["Date"]});
      const provider=new Demeter("preprod","stub");
      let rows:UTxO[]=[];
      const ref=(i:UTxO["input"])=>i.txHash+"#"+i.outputIndex;
      provider.get=async()=>({time:Math.floor(Date.now()/1000),slot:0});
      provider.fetchCostModels=async()=>[DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,DEFAULT_V3_COST_MODEL_LIST];
      provider.fetchProtocolParameters=async()=>DEFAULT_PROTOCOL_PARAMETERS;
      provider.byRef=async refs=>rows.filter(r=>refs.some(x=>ref(r.input)===ref(x)));
      provider.fetchAddressUTxOs=async (a,asset)=>rows.filter(r=>r.output.address===a&&(!asset||r.output.amount.some(x=>x.unit===asset)));
      provider.submitTx=async cbor=>{
        const tx=core.Transaction.fromCbor(cbor as never);
        const hash=tx.getId();
        for(const i of tx.body().inputs().values()){
          rows=rows.filter(row=>ref(row.input)!==i.transactionId()+"#"+i.index());
        }
        tx.body().outputs().forEach((out,i)=>rows.push(core.fromTxUnspentOutput(
          new core.TransactionUnspentOutput(new core.TransactionInput(hash,BigInt(i)),out))));
        return hash;
      };
      const app=new Pilot(provider,dir);
      async function payer(i:number){
        const wallet=new MeshWallet({networkId:0,key:{type:"mnemonic",words:MeshWallet.brew() as string[]}});
        await wallet.init();
        const address=await wallet.getChangeAddress();
        for(const [outputIndex,quantity] of ["100000000","10000000","10000000"].entries())
          rows.push({input:{txHash:String(i).padStart(64,"0"),outputIndex},output:{address,amount:[{unit:"lovelace",quantity}]}});
        return async(action:string,data:object={})=>{
          const utxos=rows.filter(u=>u.output.address===address).map(u=>core.toTxUnspentOutput(u).toCbor());
          const review=await app.prepare({action,address:core.Address.fromBech32(address).toBytes(),utxos,...data} as never);
          const witnesses=await wallet.signTxWitnesses(review.tx);
          const result=await app.submit({ticket:review.ticket,witnesses} as never);
          expect(result.hash).toBe(review.hash);
          expect((await app.status()).receipts.find(r=>r.hash===review.hash)?.observed).toBeTruthy();
          return review.hash;
        };
      }
      const host=await payer(1);
      await host("setup");
      const closes=Date.now()+900000;
      const parent=await host("create",{terms:{title:"Pickleball",place:"Park",category:"Sports",
        price:5,closes,early:closes+600000,late:closes+1200000}});
      for(let i=2;i<6;i++)await (await payer(i))("join",{parent,choices:["early","late"]});
      const last=await payer(6);
      await last("join",{parent,choices:["late"]});
      const plan=(await app.status()).plans[0];
      expect(plan.slots[0].roster).toHaveLength(4);
      await host("settle",{parent,slot:"early"});
      const after=(await app.status()).plans[0];
      expect(after.slots[0].joinable).toBe(false);
      expect(after.seats).toHaveLength(1);
      expect(after.pastSeats).toHaveLength(4);
      expect(after.pastSeats.every(s=>s.outcome==="settle" && s.session==="early")).toBe(true);
      const target=after.seats[0].ref;
      await expect(last("refund",{parent,target})).rejects.toThrow(/deadline/);
      vi.setSystemTime(closes+60000);
      await last("refund",{parent,target});
      const closed=(await app.status()).plans[0];
      expect(closed.seats).toHaveLength(0);
      expect(closed.pastSeats.filter(s=>s.outcome==="refund")).toHaveLength(1);
    }finally{rmSync(dir,{recursive:true,force:true});}
  },60000);
});
