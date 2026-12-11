// Read-only diagnostic. Never use a wallet check as evidence of a deposit.
export function discoverWallets(cardano) {
  return Object.values(cardano ?? {}).filter(wallet =>
    typeof wallet?.enable === "function" && typeof wallet.name === "string" && wallet.name.trim()
  )
}

export async function checkNetwork(wallet) {
  const api = await wallet.enable()
  const network = await api.getNetworkId()
  if (network === 1) return "Mainnet detected. PACT does not accept mainnet payments."
  if (network === 0) return "Test network detected. Check your wallet settings for Preprod. This check cannot distinguish Preprod from Preview."
  return "Unknown network. Check your wallet settings."
}

export function walletCheck(modal) {
  modal("Check wallet network", `
    <p>Choose a Cardano extension and approve access in your wallet. PACT will only check the network. This does not fund a booking or request a signature.</p>
    <div id="wallet-list"></div>
    <p role="status" id="wallet-result"></p>`)
  const list = document.querySelector("#wallet-list")
  const result = document.querySelector("#wallet-result")
  const wallets = discoverWallets(window.cardano)
  if (!wallets.length) {
    result.textContent = "No Cardano wallet detected. Open this app in a browser with your wallet extension enabled, then try again."
  }
  for (const wallet of wallets) {
    const button = document.createElement("button")
    button.className = "secondary"
    button.textContent = "Check " + wallet.name
    button.onclick = async () => {
      for (const item of list.children) item.disabled = true
      result.textContent = "Waiting for your wallet…"
      try {
        result.textContent = wallet.name + " · " + await checkNetwork(wallet)
      } catch {
        result.textContent = "Wallet access was declined or unavailable. No transaction was requested."
      } finally {
        for (const item of list.children) item.disabled = false
      }
    }
    list.append(button)
  }
}
