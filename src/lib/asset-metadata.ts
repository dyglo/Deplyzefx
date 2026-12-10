const CURRENCY_NAMES: Record<string, string> = {
  USD: 'U.S. Dollar',
  EUR: 'Euro',
  GBP: 'British Pound',
  JPY: 'Japanese Yen',
  CHF: 'Swiss Franc',
  AUD: 'Australian Dollar',
  CAD: 'Canadian Dollar',
  NZD: 'New Zealand Dollar',
  CNH: 'Chinese Yuan (Offshore)',
  CNY: 'Chinese Yuan',
  HKD: 'Hong Kong Dollar',
  SGD: 'Singapore Dollar',
  SEK: 'Swedish Krona',
  NOK: 'Norwegian Krone',
  MXN: 'Mexican Peso',
  ZAR: 'South African Rand',
  TRY: 'Turkish Lira',
  PLN: 'Polish Zloty',
  INR: 'Indian Rupee',
  USDT: 'TetherUS',
  USDC: 'USD Coin',
  FDUSD: 'First Digital USD',
  BUSD: 'Binance USD',
  XAU: 'Gold Spot',
  XAG: 'Silver Spot',
  XPT: 'Platinum Spot',
  XPD: 'Palladium Spot',
};

const KNOWN_ASSET_NAMES: Record<string, string> = {
  XAUUSD: 'Gold Spot / U.S. Dollar',
  XAGUSD: 'Silver Spot / U.S. Dollar',
  XPTUSD: 'Platinum Spot / U.S. Dollar',
  XPDUSD: 'Palladium Spot / U.S. Dollar',
  XAUEUR: 'Gold Spot / Euro',
  GOLD: 'Gold Spot / U.S. Dollar',
  SILVER: 'Silver Spot / U.S. Dollar',
  USOIL: 'WTI Crude Oil / U.S. Dollar',
  WTI: 'WTI Crude Oil / U.S. Dollar',
  WTIUSD: 'WTI Crude Oil / U.S. Dollar',
  UKOIL: 'Brent Crude Oil / U.S. Dollar',
  BRENT: 'Brent Crude Oil / U.S. Dollar',
  NGAS: 'Natural Gas / U.S. Dollar',
  NAS100: 'US Tech 100 Index',
  US100: 'US Tech 100 Index',
  USTEC: 'US Tech 100 Index',
  NDX: 'NASDAQ 100 Index',
  SPX: 'S&P 500 Index',
  SPX500: 'S&P 500 Index',
  US500: 'S&P 500 Index',
  US30: 'Dow Jones 30 Index',
  DJI: 'Dow Jones Industrial Average',
  GER40: 'Germany 40 Index',
  DE40: 'Germany 40 Index',
  DAX: 'Germany 40 Index',
  UK100: 'UK 100 Index',
  JP225: 'Nikkei 225 Index',
  DXY: 'U.S. Dollar Currency Index',
  ES: 'E-mini S&P 500 Futures',
  NQ: 'E-mini Nasdaq-100 Futures',
  YM: 'Mini Dow Jones Futures',
  GC: 'Gold Futures',
  SI: 'Silver Futures',
  CL: 'Crude Oil Futures',
  BTCUSDT: 'Bitcoin / TetherUS',
  BTCUSD: 'Bitcoin / U.S. Dollar',
  BTCUSDC: 'Bitcoin / USD Coin',
  BTC: 'Bitcoin Perpetual',
  ETHUSDT: 'Ethereum / TetherUS',
  ETHUSD: 'Ethereum / U.S. Dollar',
  ETHUSDC: 'Ethereum / USD Coin',
  ETH: 'Ethereum Perpetual',
  SOLUSDT: 'Solana / TetherUS',
  SOLUSD: 'Solana / U.S. Dollar',
  SOL: 'Solana Perpetual',
  XRPUSDT: 'XRP / TetherUS',
  XRPUSD: 'XRP / U.S. Dollar',
  BNBUSDT: 'BNB / TetherUS',
  ADAUSDT: 'Cardano / TetherUS',
  DOGEUSDT: 'Dogecoin / TetherUS',
  AVAXUSDT: 'Avalanche / TetherUS',
  LINKUSDT: 'Chainlink / TetherUS',
  SUIUSDT: 'Sui / TetherUS',
};

const CRYPTO_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  XRP: 'XRP',
  BNB: 'BNB',
  ADA: 'Cardano',
  DOGE: 'Dogecoin',
  AVAX: 'Avalanche',
  LINK: 'Chainlink',
  DOT: 'Polkadot',
  LTC: 'Litecoin',
  BCH: 'Bitcoin Cash',
  ATOM: 'Cosmos',
  UNI: 'Uniswap',
  SUI: 'Sui',
  APT: 'Aptos',
  ARB: 'Arbitrum',
  OP: 'Optimism',
  NEAR: 'NEAR Protocol',
  TON: 'Toncoin',
  TRX: 'TRON',
  HYPE: 'Hyperliquid',
  AAVE: 'Aave',
  PEPE: 'Pepe',
  SHIB: 'Shiba Inu',
};

/**
 * Strips filename extensions, trailing timeframe/period tags (e.g. _H1, -M15, _1h, _1D),
 * and date ranges so tickers appear cleanly as `XAUUSD`, `EURUSD`, `BTCUSDT`, etc.
 */
export function normalizeCleanSymbol(raw: string): string {
  const withoutExt = raw.trim().replace(/\.[^.]+$/, '');
  const upper = withoutExt.toUpperCase();

  // Preserve Binance perpetual ".P" or FinzData contract suffixes if already clean tickers
  if (/^[A-Z0-9]+\.P$/.test(upper) || /^[A-Z]{1,6}\.[A-Z0-9]{2,12}$/.test(upper)) {
    return upper;
  }

  // Strip trailing timeframe / export / date tokens separated by _, -, or space
  const stripped = upper.replace(
    /(?:[_\-\s]+(?:M(?:1|2|3|5|10|15|30|45|60)|H(?:1|2|3|4|6|8|12)|D(?:1)?|W(?:1)?|MN|1M|3M|5M|15M|30M|45M|1H|2H|4H|6H|8H|12H|1D|1W|1MIN|5MIN|15MIN|30MIN|60MIN|HOURLY|DAILY|WEEKLY|OHLCV?|CANDLES?|BARS?|DATA|HISTORY|REPLAY|\d{4}(?:[_\-]?\d{2}){0,2}))+$/i,
    '',
  );

  // If 6-letter FX / precious metal pair with separator (e.g. XAU_USD, EUR-USD, GBP/USD), collapse to XAUUSD
  const compactPair = stripped.replace(/[_\-/\s]+/g, '');
  if (/^(?:XAU|XAG|XPT|XPD|EUR|USD|GBP|JPY|CHF|AUD|CAD|NZD|CNH|HKD|SGD|SEK|NOK|MXN|ZAR|TRY){2}$/.test(compactPair)) {
    return compactPair;
  }

  // Preserve Coinbase-style dash pairs like BTC-USD, ETH-EUR
  if (/^[A-Z0-9]{2,10}-[A-Z]{3,5}$/.test(stripped)) {
    return stripped;
  }

  const cleaned = stripped.replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  return cleaned || 'SYMBOL';
}

export function displayTicker(symbol: string): string {
  const bare = symbol.includes(':') ? symbol.split(':').slice(1).join(':') : symbol;
  return normalizeCleanSymbol(bare);
}

/**
 * Maps a ticker to a TradingView-style human-readable instrument name
 * (e.g. `XAUUSD` -> `Gold Spot / U.S. Dollar`, `EURUSD` -> `Euro / U.S. Dollar`).
 */
export function displayAssetTitle(symbol: string): string {
  const ticker = displayTicker(symbol);
  const compact = ticker.replace(/[-_/]/g, '').replace(/\.P$/, '');
  const isPerp = ticker.endsWith('.P');

  if (KNOWN_ASSET_NAMES[compact]) {
    return isPerp ? `${KNOWN_ASSET_NAMES[compact]} Perpetual` : KNOWN_ASSET_NAMES[compact];
  }

  // 6-character FX / metal pair (e.g. EURCAD -> Euro / Canadian Dollar)
  if (/^[A-Z]{6}$/.test(compact)) {
    const base = compact.slice(0, 3);
    const quote = compact.slice(3, 6);
    if (CURRENCY_NAMES[base] && CURRENCY_NAMES[quote]) {
      return `${CURRENCY_NAMES[base]} / ${CURRENCY_NAMES[quote]}`;
    }
  }

  // Crypto pairs (e.g. ETHUSDT, SOL-USD, AVAXUSDC)
  for (const quote of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'EUR', 'GBP', 'BTC', 'ETH']) {
    if (compact.endsWith(quote) && compact.length > quote.length + 1) {
      const base = compact.slice(0, -quote.length);
      const baseName = CRYPTO_NAMES[base] ?? base;
      const quoteName = CURRENCY_NAMES[quote] ?? quote;
      return isPerp ? `${baseName} / ${quoteName} Perpetual` : `${baseName} / ${quoteName}`;
    }
  }

  if (CRYPTO_NAMES[compact]) {
    return `${CRYPTO_NAMES[compact]} / U.S. Dollar`;
  }

  return ticker;
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
}

function goldBullionIcon(): string {
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill="#D99B00"/>
    <path d="M12.4 10.2h7.2l1.2 3.8H11.2z" fill="#FFFDF5"/>
    <path d="M7.8 15.8h7.2l1.2 3.8H6.6z" fill="#FFFDF5"/>
    <path d="M17.0 15.8h7.2l1.2 3.8H15.8z" fill="#FFFDF5"/>
    <path d="M10.2 21.2h11.6" stroke="#FFE9A3" stroke-width="1.2" stroke-linecap="round" opacity=".65"/>
  </svg>`);
}

function silverBullionIcon(): string {
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill="#8C96A5"/>
    <path d="M12.4 10.2h7.2l1.2 3.8H11.2z" fill="#F8FAFC"/>
    <path d="M7.8 15.8h7.2l1.2 3.8H6.6z" fill="#F8FAFC"/>
    <path d="M17.0 15.8h7.2l1.2 3.8H15.8z" fill="#F8FAFC"/>
  </svg>`);
}

function oilIcon(): string {
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill="#232832"/>
    <path d="M16 7.5C16 7.5 10 14.6 10 18.8a6 6 0 0 0 12 0C22 14.6 16 7.5 16 7.5z" fill="#E6EEF8"/>
    <path d="M13.5 19.3a2.7 2.7 0 0 0 2.7 2.7" stroke="#232832" stroke-width="1.5" stroke-linecap="round" fill="none"/>
  </svg>`);
}

function flagCircleDefs(code: string, cx: number, cy: number, r: number, clipId: string): string {
  let content = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#3B4252"/>`;
  switch (code) {
    case 'USD':
      content = `
        <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" fill="#FFFFFF"/>
        <g fill="#D22730">
          <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 0.32}"/>
          <rect x="${cx - r}" y="${cy - r * 0.36}" width="${r * 2}" height="${r * 0.32}"/>
          <rect x="${cx - r}" y="${cy + r * 0.28}" width="${r * 2}" height="${r * 0.32}"/>
          <rect x="${cx - r}" y="${cy + r * 0.78}" width="${r * 2}" height="${r * 0.32}"/>
        </g>
        <rect x="${cx - r}" y="${cy - r}" width="${r * 1.05}" height="${r * 1.08}" fill="#1E3A8A"/>`;
      break;
    case 'EUR':
      content = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#003399"/>
        <circle cx="${cx}" cy="${cy}" r="${r * 0.56}" fill="none" stroke="#FFCC00" stroke-width="${r * 0.2}" stroke-dasharray="${r * 0.18} ${r * 0.41}"/>`;
      break;
    case 'GBP':
      content = `
        <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" fill="#012169"/>
        <path d="M${cx - r} ${cy - r}L${cx + r} ${cy + r}M${cx + r} ${cy - r}L${cx - r} ${cy + r}" stroke="#FFFFFF" stroke-width="${r * 0.36}"/>
        <path d="M${cx - r} ${cy - r}L${cx + r} ${cy + r}M${cx + r} ${cy - r}L${cx - r} ${cy + r}" stroke="#C8102E" stroke-width="${r * 0.16}"/>
        <path d="M${cx} ${cy - r}V${cy + r}M${cx - r} ${cy}H${cx + r}" stroke="#FFFFFF" stroke-width="${r * 0.48}"/>
        <path d="M${cx} ${cy - r}V${cy + r}M${cx - r} ${cy}H${cx + r}" stroke="#C8102E" stroke-width="${r * 0.28}"/>`;
      break;
    case 'JPY':
      content = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFFFFF"/>
        <circle cx="${cx}" cy="${cy}" r="${r * 0.5}" fill="#BC002D"/>`;
      break;
    case 'CHF':
      content = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#D52B1E"/>
        <rect x="${cx - r * 0.18}" y="${cy - r * 0.55}" width="${r * 0.36}" height="${r * 1.1}" fill="#FFFFFF"/>
        <rect x="${cx - r * 0.55}" y="${cy - r * 0.18}" width="${r * 1.1}" height="${r * 0.36}" fill="#FFFFFF"/>`;
      break;
    case 'CAD':
      content = `
        <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" fill="#FFFFFF"/>
        <rect x="${cx - r}" y="${cy - r}" width="${r * 0.55}" height="${r * 2}" fill="#D80621"/>
        <rect x="${cx + r * 0.45}" y="${cy - r}" width="${r * 0.55}" height="${r * 2}" fill="#D80621"/>
        <circle cx="${cx}" cy="${cy}" r="${r * 0.28}" fill="#D80621"/>`;
      break;
    case 'AUD':
    case 'NZD':
      content = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#012169"/>
        <path d="M${cx - r} ${cy - r * 0.35}H${cx}M${cx - r * 0.5} ${cy - r}V${cy + r * 0.1}" stroke="#FFFFFF" stroke-width="${r * 0.26}"/>
        <path d="M${cx - r} ${cy - r * 0.35}H${cx}M${cx - r * 0.5} ${cy - r}V${cy + r * 0.1}" stroke="#C8102E" stroke-width="${r * 0.13}"/>
        <circle cx="${cx + r * 0.4}" cy="${cy + r * 0.32}" r="${r * 0.14}" fill="${code === 'NZD' ? '#C8102E' : '#FFFFFF'}"/>
        <circle cx="${cx + r * 0.45}" cy="${cy - r * 0.28}" r="${r * 0.11}" fill="#FFFFFF"/>`;
      break;
    default:
      content = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#2F5D8A"/>
        <text x="${cx}" y="${cy + r * 0.32}" text-anchor="middle" font-family="Inter,sans-serif" font-size="${r * 0.72}" font-weight="700" fill="#FFFFFF">${code.slice(0, 2)}</text>`;
  }
  return `<defs><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs><g clip-path="url(#${clipId})">${content}</g>`;
}

function forexPairIcon(base: string, quote: string): string {
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    ${flagCircleDefs(quote, 20.5, 20.5, 9.5, 'q')}
    <circle cx="11.5" cy="11.5" r="10.7" fill="#101114"/>
    ${flagCircleDefs(base, 11.5, 11.5, 9.5, 'b')}
  </svg>`);
}

function indexBadgeIcon(label: string, bg: string): string {
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill="${bg}"/>
    <text x="16" y="19.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="10.5" font-weight="700" fill="#FFFFFF">${label}</text>
  </svg>`);
}

function cryptoBadgeIcon(symbol: string): string | undefined {
  const palette: Record<string, [string, string]> = {
    BTC: ['#F7931A', '₿'],
    ETH: ['#627EEA', 'Ξ'],
    SOL: ['#14F195', 'S'],
    XRP: ['#23292F', 'X'],
    BNB: ['#F3BA2F', 'B'],
    DOGE: ['#C2A633', 'Ð'],
    ADA: ['#0033AD', 'A'],
    AVAX: ['#E84142', 'A'],
    LINK: ['#2A5ADA', 'L'],
    SUI: ['#4DA2FF', 'S'],
    LTC: ['#345D9D', 'Ł'],
    HYPE: ['#23C69A', 'H'],
  };
  const hit = palette[symbol];
  if (!hit) return undefined;
  const [bg, glyph] = hit;
  const fg = bg === '#14F195' || bg === '#F3BA2F' ? '#101114' : '#FFFFFF';
  return svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill="${bg}"/>
    <text x="16" y="21" text-anchor="middle" font-family="Inter,sans-serif" font-size="16" font-weight="700" fill="${fg}">${glyph}</text>
  </svg>`);
}

/**
 * Returns a TradingView-style vector icon data URI for metals, FX pairs,
 * commodities, indices, and major crypto assets.
 */
export function assetIconDataUri(symbol: string): string | undefined {
  const ticker = displayTicker(symbol);
  const compact = ticker.replace(/[-_/]/g, '').replace(/\.P$/, '');

  if (compact.startsWith('XAU') || compact === 'GOLD' || compact === 'GC') return goldBullionIcon();
  if (compact.startsWith('XAG') || compact === 'SILVER' || compact === 'SI') return silverBullionIcon();
  if (/^(USOIL|UKOIL|WTI|BRENT|CL)/.test(compact)) return oilIcon();

  if (/^(NAS100|US100|USTEC|NDX|NQ)$/.test(compact)) return indexBadgeIcon('100', '#0EA5E9');
  if (/^(SPX|SPX500|US500|ES)$/.test(compact)) return indexBadgeIcon('500', '#DC2626');
  if (/^(US30|DJI|YM)$/.test(compact)) return indexBadgeIcon('30', '#2563EB');
  if (/^(GER40|DE40|DAX)$/.test(compact)) return indexBadgeIcon('40', '#1D4ED8');
  if (/^(UK100)$/.test(compact)) return indexBadgeIcon('UK', '#1E3A8A');
  if (/^(JP225)$/.test(compact)) return indexBadgeIcon('JP', '#BC002D');
  if (compact === 'DXY') return indexBadgeIcon('DXY', '#16A34A');

  if (/^[A-Z]{6}$/.test(compact)) {
    const base = compact.slice(0, 3);
    const quote = compact.slice(3, 6);
    if (CURRENCY_NAMES[base] && CURRENCY_NAMES[quote]) {
      return forexPairIcon(base, quote);
    }
  }

  for (const quote of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'EUR', 'GBP', 'BTC', 'ETH']) {
    if (compact.endsWith(quote) && compact.length > quote.length + 1) {
      const base = compact.slice(0, -quote.length);
      const icon = cryptoBadgeIcon(base);
      if (icon) return icon;
    }
  }
  return cryptoBadgeIcon(compact);
}
