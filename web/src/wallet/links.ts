// Official ways to open this page inside a wallet's own mobile browser, and where to install the wallets.
// MetaMask: docs.metamask.io "Use deeplinks" (https://link.metamask.io/dapp/{dappUrl}).
// OKX Wallet: web3.okx.com "App Universal Link" (okx://wallet/dapp/url?dappUrl=..., wrapped in web3.okx.com/download?deeplink=...).
// Both are untested here: no phone with either app was available.
export const metamaskMobileLink = (pageUrl: string) => `https://link.metamask.io/dapp/${pageUrl.replace(/^https?:\/\//, '')}`;
export const okxMobileLink = (pageUrl: string) => `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(pageUrl)}`)}`;
export const INSTALL = { metamask: 'https://metamask.io/download/', okx: 'https://www.okx.com/download' } as const;
export const isPhone = () => /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent);
