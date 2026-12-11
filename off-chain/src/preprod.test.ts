import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {afterEach,describe,it,expect,vi} from "vitest";
import {core,DEFAULT_PROTOCOL_PARAMETERS,DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,deserializeAddress,mConStr0,mConStr1,MeshWallet,serializeData,TxBuilder,type UTxO} from "@meshsdk/core";
import {Demeter} from "./demeter.js";
import {hasBundledBlueprint} from "./contract.js";
import {maxCapacity,minCapacity} from "./match.js";
import {Pilot,scriptFor,walletAddress} from "./preprod.js";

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
        expect(cbor.length/2).toBeLessThanOrEqual(DEFAULT_PROTOCOL_PARAMETERS.maxTxSize);
        const redeemers=tx.witnessSet().redeemers()?.values()??[];
        const memory=redeemers.reduce((sum,r)=>sum+r.exUnits().mem(),0n);
        const steps=redeemers.reduce((sum,r)=>sum+r.exUnits().steps(),0n);
        expect(memory).toBeLessThanOrEqual(BigInt(DEFAULT_PROTOCOL_PARAMETERS.maxTxExMem));
        expect(steps).toBeLessThanOrEqual(BigInt(DEFAULT_PROTOCOL_PARAMETERS.maxTxExSteps));
        for(const i of tx.body().inputs().values()){
          rows=rows.filter(row=>ref(row.input)!==i.transactionId()+"#"+i.index());
        }
        tx.body().outputs().forEach((out,i)=>rows.push(core.fromTxUnspentOutput(
          new core.TransactionUnspentOutput(new core.TransactionInput(hash,BigInt(i)),out))));
        return hash;
      };
      const app=new Pilot(provider,dir);
      const reserveDrafts=new Map<string,Awaited<ReturnType<Pilot["prepare"]>>>();
      async function payer(i:number){
        const wallet=new MeshWallet({networkId:0,key:{type:"mnemonic",words:MeshWallet.brew() as string[]}});
        await wallet.init();
        const address=await wallet.getChangeAddress();
        for(const [outputIndex,quantity] of ["100000000","10000000","10000000"].entries())
          rows.push({input:{txHash:String(i).padStart(64,"0"),outputIndex},output:{address,amount:[{unit:"lovelace",quantity}]}});
        return async(action:string,data:object={})=>{
          const utxos=rows.filter(u=>u.output.address===address).map(u=>core.toTxUnspentOutput(u).toCbor());
          const review=await app.prepare({action,address:core.Address.fromBech32(address).toBytes(),utxos,...data} as never);
          if(action==="create") reserveDrafts.set(review.hash,review);
          const witnesses=await wallet.signTxWitnesses(review.tx);
          const result=await app.submit({ticket:review.ticket,witnesses} as never);
          expect(result.hash).toBe(review.hash);
          expect((await app.status()).receipts.find(r=>r.hash===review.hash)?.observed).toBeTruthy();
          return review.hash;
        };
      }
      const treasury=await payer(1);
      expect(app.verification()).toBeNull();
      const settingsHash=await treasury("setup");
      const verified=app.verification()!;
      expect(verified.launch).toBe(settingsHash);
      expect(verified.contract).toBe((await app.status()).escrow);
      expect(verified.policy).toBe((await app.status()).policy);
      expect(verified.settings).toMatch(/^addr_test1/);
      const host=await payer(9);
      const closes=Date.now()+900000;
      const terms={title:"Pickleball",place:"Park",category:"Sports",price:20,closes,early:closes+600000,late:closes+1200000};
      const treasuryAddress=(await app.status()).treasury;
      const directPlan=await host("create",{terms:{...terms,price:50}});
      const buyers=await Promise.all([20,21,22,23].map(payer));
      for(const join of buyers) await join("join",{parent:directPlan,choices:["early"]});
      const directPayout=await host("settle",{parent:directPlan,slot:"early"});
      expect(rows.some(r=>r.input.txHash===directPayout && r.output.address===treasuryAddress && r.output.amount[0].quantity==="2000000")).toBe(true);
      expect((await app.status()).feeAccounts.party).toBeNull();

      const settingsHosted=await treasury("create",{terms:{...terms,title:"Pickleball Doubles",price:5}});
      const firstReview=reserveDrafts.get(settingsHosted)!;
      expect(firstReview.summary).toContain("two 3 tADA reserves for Pickleball Doubles");
      expect(firstReview.outputs.filter(o=>!o.change).map(o=>o.lovelace).sort()).toEqual(["2000000","3000000","3000000"]);
      expect((await app.status()).feeAccounts.party).toBe("0");
      await expect(treasury("fundFees",{feeContract:"party"})).rejects.toThrow(/already exists/);
      for(const join of buyers) await join("join",{parent:settingsHosted,choices:["early"]});
      const combined=await treasury("settle",{parent:settingsHosted,slot:"early"});
      expect(rows.some(r=>r.input.txHash===combined && r.output.address===treasuryAddress && r.output.amount[0].quantity==="23000000")).toBe(true);
      const parent=await host("create",{terms});
      for(let i=2;i<6;i++)await (await payer(i))("join",{parent,choices:["early","late"]});
      const last=await payer(6);
      await last("join",{parent,choices:["late"]});
      const plan=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(plan.slots[0].roster).toHaveLength(4);
      const payout=await host("settle",{parent,slot:"early"});
      expect(plan.feeBps).toBe(100);
      expect(rows.some(row=>row.input.txHash===payout && row.output.address===plan.venue &&
        row.output.amount[0].quantity==="82200000")).toBe(true);
      expect((await app.status()).feeAccounts.party).toBe("800000");
      await expect(host("collectFees")).rejects.toThrow(/Settings/);
      await treasury("collectFees",{feeContract:"party"});
      expect((await app.status()).feeAccounts.party).toBe("0");
      const after=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(after.slots[0].joinable).toBe(false);
      expect(after.seats).toHaveLength(1);
      expect(after.pastSeats).toHaveLength(4);
      expect(after.pastSeats.every(s=>s.outcome==="settle" && s.session==="early")).toBe(true);
      // Exercise the most expensive supported size with two choices per deposit
      // and a rolling balance. Fixed pledges keep their original fee account.
      await treasury("fundFees",{feeContract:"sized"});
      const large=await host("create",{terms:{...terms,price:5,capacity:maxCapacity}});
      for(let i=0;i<maxCapacity-1;i++) await (await payer(40+i))("join",{parent:large,choices:["early","late"]});
      await expect(host("settle",{parent:large,slot:"late"})).rejects.toThrow(/no longer complete/);
      const finalPlayer=await payer(70);
      await finalPlayer("join",{parent:large,choices:["late"]});
      const capped=(await app.status()).plans.find(p=>p.hash===large)!;
      expect(capped.terms?.capacity).toBe(maxCapacity);
      expect(capped.slots[1].roster).toHaveLength(maxCapacity);
      const largePayout=await host("settle",{parent:large,slot:"late"});
      expect(rows.some(u=>u.input.txHash===largePayout && u.output.address===capped.venue &&
        u.output.amount[0].quantity===String(3000000+maxCapacity*4950000))).toBe(true);
      expect((await app.status()).feeAccounts).toEqual({party:String(maxCapacity*50000),bundled:null,sized:"0",fixed:null});
      await treasury("collectFees",{feeContract:"party"});
      const small=await treasury("create",{terms:{...terms,capacity:minCapacity}});
      for(const join of buyers.slice(0,minCapacity)) await join("join",{parent:small,choices:["early"]});
      await expect(last("join",{parent:small,choices:["early"]})).rejects.toThrow(/filled/);
      await treasury("settle",{parent:small,slot:"early"});
      await last("join",{parent:small,choices:["late"]});
      // One signature funds two seats as a single indivisible input.
      const duo=await host("create",{terms});
      const couple=await payer(74);
      const partyHash=await couple("join",{parent:duo,choices:["early","late"],quantity:2});
      const duoPlan=(await app.status()).plans.find(p=>p.hash===duo)!;
      expect(duoPlan.partySeats).toBe(true);
      expect(duoPlan.seats).toHaveLength(1);
      expect(duoPlan.seats[0].quantity).toBe(2);
      expect(rows.some(r=>r.input.txHash===partyHash && r.output.amount[0].quantity==="40000000")).toBe(true);
      await expect(couple("join",{parent:duo,choices:["early"]})).rejects.toThrow(/already joined/);
      await expect(host("settle",{parent:duo,slot:"early"})).rejects.toThrow(/complete/);
      for (const buyer of buyers.slice(0,2)) await buyer("join",{parent:duo,choices:["late"]});
      await host("settle",{parent:duo,slot:"late"});
      const paidParty=(await app.status()).plans.find(p=>p.hash===duo)!;
      expect(paidParty.pastSeats.find(s=>s.quantity===2)?.session).toBe("late");
      expect(paidParty.seats).toHaveLength(0);

      // With one opening on each boat, two independently funded seats may join.
      const split=await host("create",{terms:{...terms,capacity:2,price:5}});
      await buyers[0]("join",{parent:split,choices:["early"]});
      await buyers[1]("join",{parent:split,choices:["late"]});
      await expect(couple("join",{parent:split,choices:["early","late"],quantity:2})).rejects.toThrow(/too few/);
      await expect(couple("join",{parent:split,choices:["early"],quantity:1.5})).rejects.toThrow(/whole seat/);
      await couple("join",{parent:split,choices:["early","late"],quantity:2,together:false});
      await host("settle",{parent:split,slot:"early"});
      const splitPlan=(await app.status()).plans.find(p=>p.hash===split)!;
      expect(splitPlan.seats).toHaveLength(2);
      expect(splitPlan.pastSeats.filter(s=>s.session==="early")).toHaveLength(2);
      const sailing=await host("create",{terms});
      await host("join",{parent:sailing,choices:["early","late"],quantity:2});
      await last("join",{parent:sailing,choices:["late"]});
      const family=await payer(90);
      const familyPlan=await family("create",{terms:{...terms,price:5,capacity:maxCapacity}});
      await family("join",{parent:familyPlan,quantity:maxCapacity,together:false,choices:["early","late"]});
      const familyStatus=(await app.status()).plans.find(p=>p.hash===familyPlan)!;
      const familyTargets=[...familyStatus.seats,...familyStatus.slots].map(s=>s.ref);
      expect(familyTargets).toHaveLength(maxCapacity+2);
      const emptyPlan=await host("create",{terms});
      const openSailing=(await app.status()).plans.find(p=>p.hash===sailing)!;
      expect(openSailing.bundleRecovery).toBe(true);
      const hostSeat=openSailing.seats.find(s=>s.owner===openSailing.hostKey)!;
      const otherSeat=openSailing.seats.find(s=>s.owner!==openSailing.hostKey)!;
      const targets=[hostSeat.ref,...openSailing.slots.map(s=>s.ref)];
      await expect(host("refund",{parent:sailing,targets})).rejects.toThrow(/deadline/);
      const target=after.seats[0].ref;
      await expect(last("refund",{parent,target})).rejects.toThrow(/deadline/);
      vi.setSystemTime(closes+60000);
      await expect(host("refund",{parent:sailing,targets:[targets[0],targets[0]]})).rejects.toThrow(/distinct/);
      await expect(host("refund",{parent:sailing,targets:[targets[1],otherSeat.ref]})).rejects.toThrow(/same payment key/);
      const familyReturn=await family("refund",{parent:familyPlan,targets:familyTargets});
      expect(rows.some(r=>r.input.txHash===familyReturn && r.output.address===familyStatus.venue &&
        r.output.amount[0].quantity===String((maxCapacity*5+6)*1000000))).toBe(true);
      const returned=await host("refund",{parent:sailing,targets});
      expect(rows.some(r=>r.input.txHash===returned && r.output.address===openSailing.venue &&
        r.output.amount[0].quantity==="46000000")).toBe(true);
      const result=await app.status();
      expect(result.receipts.find(r=>r.hash===returned)?.consumed).toEqual(targets);
      expect(result.plans.find(p=>p.hash===sailing)?.seats.map(s=>s.ref)).toEqual([otherSeat.ref]);
      await expect(host("refund",{parent:sailing,targets})).rejects.toThrow(/no longer available/);
      const reserves=result.plans.find(p=>p.hash===emptyPlan)!.slots.map(s=>s.ref);
      const six=await host("refund",{parent:emptyPlan,targets:reserves});
      expect(rows.some(r=>r.input.txHash===six && r.output.address===openSailing.venue &&
        r.output.amount[0].quantity==="6000000")).toBe(true);
      const guest=JSON.parse(readFileSync(join(dir,target.split("#")[0]+".json"),"utf8")).address;
      const guestInputs=rows.filter(u=>u.output.address===guest && Number(u.output.amount[0].quantity)>=5000000);
      const asCbor=(u:UTxO)=>core.toTxUnspentOutput(u).toCbor();
      const recovery={action:"refund",parent,target,address:core.Address.fromBech32(guest).toBytes(),
        utxos:["unsupported-entry",asCbor(guestInputs[0])]};
      const scan=vi.spyOn(provider,"fetchAddressUTxOs");
      expect((await app.prepare(recovery as never)).outputs).toContainEqual({address:guest,lovelace:"20000000",change:false});
      const reserved=guestInputs[1];
      const collateralUtxos=[asCbor(reserved)];
      const review=await app.prepare({...recovery,utxos:[...recovery.utxos,...collateralUtxos],collateralUtxos} as never);
      expect(scan).not.toHaveBeenCalled();
      scan.mockRestore();
      const body=core.Transaction.fromCbor(review.tx as never).body();
      const selected=(inputs:ReturnType<typeof body.inputs>)=>inputs.values().map(i=>i.transactionId()+"#"+i.index());
      expect(selected(body.collateral()!)).toContain(ref(reserved.input));
      expect(selected(body.inputs())).not.toContain(ref(reserved.input));
      expect(review.outputs).toContainEqual({address:guest,lovelace:"20000000",change:false});
      await last("refund",{parent,target,utxos:recovery.utxos,collateralUtxos});
      const unspent=(await app.status()).plans.find(p=>p.hash===small)!;
      await last("refund",{parent:small,target:unspent.seats[0].ref});
      await treasury("refund",{parent:small,target:unspent.slots[1].ref});
      const closed=(await app.status()).plans.find(p=>p.hash===parent)!;
      expect(closed.seats).toHaveLength(0);
      expect(closed.pastSeats.filter(s=>s.outcome==="refund")).toHaveLength(1);
      // Historical records predate feeBps. Use the exact original datum and
      // script format with independent guest and host keys in this test ledger.
      const deployment=JSON.parse(readFileSync(join(dir,settingsHash+".json"),"utf8")).deployment;
      const legacyEscrow=new TxBuilder({provider,network:"preprod"}).scriptAddress(scriptFor(deployment));
      const oldParent="ab".repeat(32),oldJoin="cd".repeat(32);
      const oldHost=plan.venue;
      const hostKey=deserializeAddress(oldHost).pubKeyHash,guestKey=deserializeAddress(guest).pubKeyHash;
      const oldDeadline=Date.now()+900000;
      const sessions=[0,1].map(outputIndex=>({txHash:oldParent,outputIndex}));
      const originalSeat={txHash:oldJoin,outputIndex:0};
      const oldTerms={...plan.terms,closes:oldDeadline,early:oldDeadline+600000,late:oldDeadline+1200000};
      for(const input of sessions) rows.push({input,output:{address:legacyEscrow,amount:[{unit:"lovelace",quantity:"3000000"}],
        plutusData:serializeData(mConStr0([hostKey,20000000,oldDeadline]))}});
      rows.push({input:originalSeat,output:{address:legacyEscrow,amount:[{unit:"lovelace",quantity:"20000000"}],
        plutusData:serializeData(mConStr1([guestKey,[mConStr0([oldParent,0])],hostKey,20000000,oldDeadline]))}});
      const stamp={observed:Date.now(),created:Date.now()};
      writeFileSync(join(dir,oldParent+".json"),JSON.stringify({...stamp,action:"create",address:oldHost,hash:oldParent,proof:sessions,terms:oldTerms}));
      writeFileSync(join(dir,oldJoin+".json"),JSON.stringify({...stamp,action:"join",address:guest,hash:oldJoin,parent:oldParent,choices:["early"],proof:[originalSeat]}));
      const original=(await app.status()).plans.find(p=>p.hash===oldParent)!;
      expect(original.feeBps).toBe(0);
      expect(original.slots.every(s=>s.open && !s.joinable)).toBe(true);
      await expect(last("join",{parent:oldParent,choices:["early"]})).rejects.toThrow(/closed to new deposits/);
      await expect(last("refund",{parent:oldParent,target:ref(originalSeat)})).rejects.toThrow(/deadline/);
      vi.setSystemTime(oldDeadline+60000);
      await expect(host("refund",{parent:oldParent,targets:sessions.map(ref)})).rejects.toThrow(/separate transaction/);
      for(const [claim,input,owner,quantity] of [
        [last,originalSeat,guest,"20000000"],[host,sessions[0],oldHost,"3000000"],[host,sessions[1],oldHost,"3000000"]
      ] as const){
        const hash=await claim("refund",{parent:oldParent,target:ref(input)});
        expect(rows.some(r=>r.input.txHash===hash && r.output.address===owner && r.output.amount[0].quantity===quantity)).toBe(true);
      }
    }finally{rmSync(dir,{recursive:true,force:true});}
  },60000);
});
