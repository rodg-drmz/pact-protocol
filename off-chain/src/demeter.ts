// Demeter Ogmios 6 HTTP JSON-RPC. Authentication stays on the server.
import { timeAt, type IFetcher, type ISubmitter, type Protocol, type UTxO } from "@meshsdk/core";

type Network = "preprod" | "preview" | "mainnet";
type Coin = {ada:{lovelace:number}};
type Units = {memory:number; cpu:number};
type Parameters = {
  minFeeCoefficient:number; minFeeConstant:Coin; minFeeReferenceScripts:{base:number};
  minUtxoDepositCoefficient:number; maxBlockBodySize:{bytes:number}; maxBlockHeaderSize:{bytes:number};
  maxTransactionSize:{bytes:number}; maxValueSize:{bytes:number}; stakeCredentialDeposit:Coin;
  stakePoolDeposit:Coin; minStakePoolCost:Coin; collateralPercentage:number; maxCollateralInputs:number;
  scriptExecutionPrices:{memory:string;cpu:string}; maxExecutionUnitsPerTransaction:Units;
  maxExecutionUnitsPerBlock:Units; plutusCostModels:Record<string,number[]>;
};
type Row = {
  transaction:{id:string}; index:number; address:string; datum?:string; datumHash?:string;
  value:Record<string,Record<string,number|string>>; script?:unknown;
};
function ratio(value:string) {
  const [a,b]=value.split("/").map(Number);
  if (!(a>0 && b>0)) throw Error("Invalid Ogmios execution price");
  return a/b;
}
export function protocol(p:Parameters,epoch:number):Protocol {
  return {
    epoch,minFeeA:p.minFeeCoefficient,minFeeB:p.minFeeConstant.ada.lovelace,
    maxBlockSize:p.maxBlockBodySize.bytes,maxTxSize:p.maxTransactionSize.bytes,
    maxBlockHeaderSize:p.maxBlockHeaderSize.bytes,keyDeposit:p.stakeCredentialDeposit.ada.lovelace,
    poolDeposit:p.stakePoolDeposit.ada.lovelace,decentralisation:0,minPoolCost:String(p.minStakePoolCost.ada.lovelace),
    priceMem:ratio(p.scriptExecutionPrices.memory),priceStep:ratio(p.scriptExecutionPrices.cpu),
    maxTxExMem:String(p.maxExecutionUnitsPerTransaction.memory),maxTxExSteps:String(p.maxExecutionUnitsPerTransaction.cpu),
    maxBlockExMem:String(p.maxExecutionUnitsPerBlock.memory),maxBlockExSteps:String(p.maxExecutionUnitsPerBlock.cpu),
    maxValSize:p.maxValueSize.bytes,collateralPercent:p.collateralPercentage,
    maxCollateralInputs:p.maxCollateralInputs,coinsPerUtxoSize:p.minUtxoDepositCoefficient,
    minFeeRefScriptCostPerByte:p.minFeeReferenceScripts.base
  };
}

export function meshOutput(row:Row):UTxO {
  const amount=Object.entries(row.value).flatMap(([policy,assets])=>
    Object.entries(assets).map(([asset,n])=>{
      if(typeof n==="number"&&!Number.isSafeInteger(n)) throw Error("Unsafe asset quantity");
      return {unit:policy==="ada"?asset:policy+asset,quantity:String(n)};
    }));
  return {input:{txHash:row.transaction.id,outputIndex:row.index},output:{
    address:row.address,amount,...(row.datum?{plutusData:row.datum}:{}),
    ...(row.datumHash?{dataHash:row.datumHash}:{})
  }};
}

const unsupported=async ():Promise<never>=>{throw Error("History is unavailable through Ogmios");};
export class DemeterReadError extends Error {}
export class Demeter implements IFetcher, ISubmitter {
  readonly #key:string;
  readonly #endpoint:string;
  constructor(readonly network:Network,key:string){
    if(!key.trim() || !["preprod","preview","mainnet"].includes(network)) throw Error("Check Demeter configuration");
    this.#key=key.trim();
    this.#endpoint="https://cardano-"+network+"-v6.ogmios-m1.dmtr.host";
  }
  private async rpc<T>(method:string,params?:object):Promise<T>{
    try{
      const r=await fetch(this.#endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
        headers:{"Content-Type":"application/json","dmtr-api-key":this.#key},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
      if(!r.ok)throw Error("Demeter HTTP "+r.status);
      const data=await r.json() as {id:number;result?:T;error?:{code:number}};
      if(data.id!==1 || data.result==null || data.error)throw Error("Ogmios failed "+method);
      return data.result;
    }catch(error){
      if(method==="submitTransaction")throw error;
      throw new DemeterReadError("Demeter could not complete the Preprod read ("+method+"). Try the review again.");
    }
  }
  async get(url:string){
    if(url!=="blocks/latest")return unsupported();
    const tip=await this.rpc<{slot:number}>("queryNetwork/tip");
    if(!Number.isSafeInteger(tip.slot))throw Error("No chain tip");
    return {slot:tip.slot,time:timeAt(this.network,tip.slot)/1000};
  }
  async fetchProtocolParameters(){
    const [p,epoch]=await Promise.all([this.params(),this.rpc<number>("queryLedgerState/epoch")]);
    return protocol(p,epoch);
  }
  private params(){return this.rpc<Parameters>("queryLedgerState/protocolParameters");}
  async fetchCostModels(){
    const models=(await this.params()).plutusCostModels;
    return [1,2,3].map(n=>{
      const model=models["plutus:v"+n];
      if(!Array.isArray(model)||!model.length)throw Error("Missing Plutus cost model");
      return model;
    });
  }
  private async utxos(filter:object) {
    const rows=await this.rpc<Row[]>("queryLedgerState/utxo",filter);
    // The Pledge contract and wallet funding inputs never need reference scripts.
    return rows.filter(row=>!row.script).map(meshOutput);
  }
  async fetchAddressUTxOs(address:string,asset?:string){
    const rows=await this.utxos({addresses:[address]});
    return rows.filter(u=>u.output.address===address && (!asset||u.output.amount.some(a=>a.unit===asset)));
  }
  async byRef(refs:UTxO["input"][]){
    if(!refs.length)return [];
    return this.utxos({outputReferences:refs.map(r=>({transaction:{id:r.txHash},index:r.outputIndex}))});
  }
  async fetchUTxOs(txHash:string,index?:number) {
    // Legacy gift-card commands omit the index. Only small scaffold transactions use that path.
    return this.byRef((index===undefined?Array.from({length:32},(_,i)=>i):[index]).map(outputIndex=>({txHash,outputIndex})));
  }
  async submitTx(cbor:string){
    const result=await this.rpc<{transaction:{id:string}}>("submitTransaction",{transaction:{cbor}});
    return result.transaction.id;
  }
  fetchAccountInfo=unsupported; fetchAddressTxs=unsupported; fetchAssetAddresses=unsupported;
  fetchAssetMetadata=unsupported; fetchBlockInfo=unsupported; fetchCollectionAssets=unsupported;
  fetchTxInfo=unsupported; fetchGovernanceProposal=unsupported;
}
