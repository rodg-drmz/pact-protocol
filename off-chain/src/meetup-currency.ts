// Preprod fungible tUSDM (CIP-68 label 333). Never match a wallet asset by ticker.
export const tUsdmUnit = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d";
export const returnAda = 2_000_000n;
export function meetupCurrency(terms?:{currency?:"tADA"|"tUSDM"}) {
  return terms?.currency==="tUSDM" ? "tUSDM" : "tADA";
}

export function formatTUsdm(quantity:string) {
  const units=BigInt(quantity);
  const fraction=String(units%1_000_000n).padStart(6,"0").replace(/0+$/,"");
  return String(units/1_000_000n)+(fraction?"."+fraction:"");
}
