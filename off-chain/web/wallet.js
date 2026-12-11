// Only the user-selected extension is enabled.
export function discoverWallets(cardano) {
  return Object.values(cardano ?? {}).filter(wallet =>
    typeof wallet?.enable === "function" && typeof wallet.name === "string" && wallet.name.trim()
  )
}

export async function connectTestWallet(wallet) {
  const session=await wallet.enable()
  if(await session.getNetworkId()!==0)throw Error("Switch the extension to Cardano Preprod first. Mainnet is disabled.")
  const addr=await session.getChangeAddress()
  if(!/^(?:[024]0[0-9a-f]{112}|60[0-9a-f]{56})$/i.test(addr))throw Error("Select a payment key account on Preprod.")
  return {session,addr}
}

export async function verifyAccount(session,addr){
  if(await session.getNetworkId()!==0 || await session.getChangeAddress()!==addr)
    throw Error("Account or network changed. Reconnect before continuing.")
}
