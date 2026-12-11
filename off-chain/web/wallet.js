// Only the user-selected extension is enabled.
export function discoverWallets(cardano) {
  return Object.values(cardano ?? {}).filter(wallet =>
    typeof wallet?.enable === "function" && typeof wallet.name === "string" && wallet.name.trim()
  )
}

// Cardano providers from the drmz.tech wallet registry.
const catalog = [
  {id:"vespr", name:"Vespr", url:"https://vespr.xyz/"},
  {id:"lace", name:"Lace", url:"https://www.lace.io/"},
  {id:"eternl", name:"Eternl", url:"https://eternl.io/"},
  {id:"gamechanger", name:"GameChanger", url:"https://beta-wallet.gamechanger.finance/"}
]

export function walletProviders(cardano) {
  const providers = catalog.map(def => ({...def, key:def.id, wallet:undefined}))
  const entries = Object.entries(cardano ?? {})
  for (const wallet of new Set(discoverWallets(cardano))) {
    const keys = entries.filter(([,value]) => value === wallet).map(([key]) => key).sort()
    const ids = keys.map(key=>key.toLowerCase())
    ids.push(wallet.name.toLowerCase())
    if (ids.includes("ccvault")) ids.push("eternl")
    const known = providers.find(p => ids.includes(p.id))
    if (known) known.wallet ??= wallet
    else providers.push({key:"injected:"+keys[0], name:wallet.name, wallet})
  }
  return providers
}

export async function connectTestWallet(wallet) {
  const session=await wallet.enable()
  if(await session.getNetworkId()!==0)throw Error("Switch the extension to Cardano Preprod first. Mainnet is disabled.")
  const addr=await session.getChangeAddress()
  if(!/^(?:[024]0[0-9a-f]{112}|60[0-9a-f]{56})$/i.test(addr))throw Error("Select a payment key account on Preprod.")
  return {session,addr}
}

export async function restoreTestWallet(wallet,stillSelected) {
  if (await wallet.isEnabled?.()===true && stillSelected()) return connectTestWallet(wallet)
}

export async function verifyAccount(session,addr){
  if(await session.getNetworkId()!==0 || await session.getChangeAddress()!==addr)
    throw Error("Account or network changed. Reconnect before continuing.")
}

// Address formatting shared with drmz.tech.
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATORS = [996825010, 642813549, 513874426, 1027748829, 705979059];
function polymod(values) {
  let chk = 1;
  for (const value of values) {
    const top = chk >> 25;
    chk = (chk & 33554431) << 5 ^ value;
    for (let i = 0; i < 5; i += 1) {
      if (top >> i & 1) chk ^= GENERATORS[i];
    }
  }
  return chk;
}
function hrpExpand(hrp) {
  const chars = [...hrp].map((c) => c.charCodeAt(0));
  return [...chars.map((c) => c >> 5), 0, ...chars.map((c) => c & 31)];
}
function createChecksum(hrp, data) {
  const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  return Array.from({ length: 6 }, (_, i) => mod >> 5 * (5 - i) & 31);
}
function convertBits(data, from, to, pad) {
  let acc = 0;
  let bits = 0;
  const out = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    acc = acc << from | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push(acc >> bits & maxv);
    }
  }
  if (pad && bits > 0) out.push(acc << to - bits & maxv);
  return out;
}
function hexToBytes(hex) {
  const clean = hex.trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]+$/i.test(clean) || clean.length < 56 || clean.length % 2 !== 0) {
    throw new Error("Unsupported address format");
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return unwrapCborBytes(bytes);
}
function unwrapCborBytes(bytes) {
  if (bytes[0] === 88 && bytes.length > 2 && bytes[1] + 2 === bytes.length) {
    return bytes.subarray(2);
  }
  if (bytes[0] === 89 && bytes.length > 3) {
    const len = bytes[1] << 8 | bytes[2];
    if (len + 3 === bytes.length) return bytes.subarray(3);
  }
  return bytes;
}
function hrpForAddress(bytes) {
  const header = bytes[0] ?? 0;
  const type = header >> 4;
  const network = header & 15;
  const mainnet = network === 1;
  const stake = type === 14 || type === 15;
  if (stake) return mainnet ? "stake" : "stake_test";
  return mainnet ? "addr" : "addr_test";
}
export function isCardanoBech32(value) {
  return /^(addr1|addr_test1|stake1|stake_test1)/i.test(value.trim());
}
export function cardanoAddressToBech32(raw) {
  const value = raw.trim();
  if (!value) throw new Error("Wallet did not return an address.");
  if (isCardanoBech32(value)) return value;
  const bytes = hexToBytes(value);
  if (bytes.length < 29) throw new Error("Unsupported address format");
  const hrp = hrpForAddress(bytes);
  const words = convertBits(bytes, 8, 5, true);
  const combined = [...words, ...createChecksum(hrp, words)];
  return `${hrp}1${combined.map((word) => CHARSET[word]).join("")}`;
}

// Bring forward bookmarks and pending receipts saved before the rename.
export function readPledgeItem(storage, suffix) {
  const key="pledge:"+suffix
  const previous="pact:"+suffix
  const value=storage.getItem(key)
  const legacy=storage.getItem(previous)
  if (legacy===null) return value
  try {
    if (value===null) storage.setItem(key,legacy)
    storage.removeItem(previous)
  } catch { /* Reading still works when storage is read-only. */ }
  return value ?? legacy
}
