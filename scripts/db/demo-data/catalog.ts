// Demo catalog content for local design review (men's gifts, Azerbaijani). Fictional brands only.
// Prices are qepik (1 AZN = 100). `en` is given for roughly half of the entries.

export interface DemoCategory {
  readonly az: string;
  readonly en?: string;
  readonly children: readonly { readonly az: string; readonly en?: string }[];
}

export const CATEGORIES: readonly DemoCategory[] = [
  {
    az: 'Saatlar',
    en: 'Watches',
    children: [{ az: 'Qol saatları', en: 'Wrist watches' }, { az: 'Saat aksesuarları' }],
  },
  {
    az: 'Çanta və pulqabı',
    en: 'Bags and wallets',
    children: [
      { az: 'Pulqabılar' },
      { az: 'Portfellər', en: 'Briefcases' },
      { az: 'Kürək çantaları' },
    ],
  },
  {
    az: 'Parfümeriya',
    en: 'Fragrance',
    children: [{ az: 'Kişi ətirləri', en: 'Eau de parfum' }, { az: 'Təraş sonrası' }],
  },
  {
    az: 'Aksesuarlar',
    children: [
      { az: 'Kəmərlər', en: 'Belts' },
      { az: 'Qalstuk və düymələr' },
      { az: 'Günəş eynəkləri' },
    ],
  },
  {
    az: 'Yazı ləvazimatları',
    en: 'Writing',
    children: [{ az: 'Qələmlər' }, { az: 'Bloknotlar və gündəliklər' }],
  },
  {
    az: 'Ev və səfər',
    children: [{ az: 'Termoslar və qəhvə', en: 'Thermos and coffee' }, { az: 'Səfər dəstləri' }],
  },
];

export const BRANDS: readonly string[] = [
  'Qafqaz Atelye',
  'Xəzər Saat',
  'Şirvan Dəri',
  'Mərmər',
  'Nəsimi',
  'Aran Studio',
  'Bakı Klassik',
  'Sahil',
];

export type AxisKey = 'color' | 'size' | 'volume';

export const AXES: Readonly<
  Record<
    AxisKey,
    { name: string; en: string; options: readonly { code: string; az: string; en: string }[] }
  >
> = {
  color: {
    name: 'Rəng',
    en: 'Color',
    options: [
      { code: 'black', az: 'Qara', en: 'Black' },
      { code: 'brown', az: 'Qəhvəyi', en: 'Brown' },
      { code: 'navy', az: 'Tünd göy', en: 'Navy' },
      { code: 'grey', az: 'Boz', en: 'Grey' },
    ],
  },
  size: {
    name: 'Ölçü',
    en: 'Size',
    options: [
      { code: 'size-90', az: '90 sm', en: '90 cm' },
      { code: 'size-100', az: '100 sm', en: '100 cm' },
      { code: 'size-110', az: '110 sm', en: '110 cm' },
    ],
  },
  volume: {
    name: 'Həcm',
    en: 'Volume',
    options: [
      { code: 'vol-50', az: '50 ml', en: '50 ml' },
      { code: 'vol-100', az: '100 ml', en: '100 ml' },
    ],
  },
};

export interface DemoVariant {
  /** Option code of the product's axis. */
  readonly option: string;
  readonly price?: number;
  readonly stock: number;
}

export interface DemoProduct {
  readonly key: string;
  readonly az: string;
  readonly en?: string;
  readonly cat: string;
  readonly brand: string;
  readonly price: number;
  readonly compareAt?: number;
  readonly stock?: number;
  readonly axis?: AxisKey;
  readonly variants?: readonly DemoVariant[];
  readonly featured?: boolean;
}

const v = (option: string, stock: number, price?: number): DemoVariant =>
  price === undefined ? { option, stock } : { option, stock, price };
const colors = (...stocks: number[]): DemoVariant[] =>
  ['black', 'brown', 'navy', 'grey'].slice(0, stocks.length).map((c, i) => v(c, stocks[i] ?? 0));

export const PRODUCTS: readonly DemoProduct[] = [
  {
    key: 'watch-classic',
    az: 'Klassik qol saatı Meridian',
    en: 'Meridian classic watch',
    cat: 'Qol saatları',
    brand: 'Xəzər Saat',
    price: 18900,
    compareAt: 22900,
    axis: 'color',
    variants: colors(6, 3, 0),
    featured: true,
  },
  {
    key: 'watch-sport',
    az: 'İdman qol saatı Zirvə',
    cat: 'Qol saatları',
    brand: 'Xəzər Saat',
    price: 14500,
    stock: 9,
  },
  {
    key: 'watch-steel',
    az: 'Polad qayışlı saat Nur',
    en: 'Steel strap watch Nur',
    cat: 'Qol saatları',
    brand: 'Bakı Klassik',
    price: 26900,
    stock: 4,
  },
  {
    key: 'watch-auto',
    az: 'Mexaniki saat Qala',
    cat: 'Qol saatları',
    brand: 'Bakı Klassik',
    price: 54900,
    compareAt: 62000,
    stock: 2,
    featured: true,
  },
  {
    key: 'watch-strap',
    az: 'Dəri saat qayışı',
    en: 'Leather watch strap',
    cat: 'Saat aksesuarları',
    brand: 'Şirvan Dəri',
    price: 3900,
    axis: 'color',
    variants: colors(12, 8),
  },
  {
    key: 'watch-box',
    az: 'Saat qutusu, 6 yuvalı',
    cat: 'Saat aksesuarları',
    brand: 'Mərmər',
    price: 8900,
    stock: 5,
  },
  {
    key: 'wallet-slim',
    az: 'Nazik dəri pulqabı',
    en: 'Slim leather wallet',
    cat: 'Pulqabılar',
    brand: 'Şirvan Dəri',
    price: 6900,
    axis: 'color',
    variants: colors(14, 10, 5),
    featured: true,
  },
  {
    key: 'wallet-card',
    az: 'Kart tutacağı Mini',
    cat: 'Pulqabılar',
    brand: 'Aran Studio',
    price: 3500,
    stock: 25,
  },
  {
    key: 'wallet-zip',
    az: 'Fermuarlı pulqabı',
    cat: 'Pulqabılar',
    brand: 'Qafqaz Atelye',
    price: 7900,
    compareAt: 9500,
    stock: 0,
  },
  {
    key: 'wallet-travel',
    az: 'Səyahət sənəd çantası',
    en: 'Travel document holder',
    cat: 'Pulqabılar',
    brand: 'Şirvan Dəri',
    price: 8400,
    stock: 7,
  },
  {
    key: 'brief-office',
    az: 'Ofis portfeli Direktor',
    en: 'Director office briefcase',
    cat: 'Portfellər',
    brand: 'Qafqaz Atelye',
    price: 24900,
    axis: 'color',
    variants: colors(3, 2),
    featured: true,
  },
  {
    key: 'brief-laptop',
    az: 'Noutbuk portfeli 15 düym',
    cat: 'Portfellər',
    brand: 'Aran Studio',
    price: 17900,
    compareAt: 21900,
    stock: 6,
  },
  {
    key: 'brief-slim',
    az: 'Nazik sənəd portfeli',
    cat: 'Portfellər',
    brand: 'Sahil',
    price: 12900,
    stock: 0,
  },
  {
    key: 'pack-city',
    az: 'Şəhər kürək çantası',
    en: 'City backpack',
    cat: 'Kürək çantaları',
    brand: 'Aran Studio',
    price: 11900,
    axis: 'color',
    variants: colors(10, 7, 4, 0),
  },
  {
    key: 'pack-trek',
    az: 'Səyahət kürək çantası 30 L',
    cat: 'Kürək çantaları',
    brand: 'Sahil',
    price: 15900,
    stock: 8,
  },
  {
    key: 'pack-mini',
    az: 'Mini çiyin çantası',
    cat: 'Kürək çantaları',
    brand: 'Sahil',
    price: 6400,
    stock: 15,
  },
  {
    key: 'perf-oud',
    az: 'Ud ətri Gecə',
    en: 'Oud perfume Night',
    cat: 'Kişi ətirləri',
    brand: 'Nəsimi',
    price: 14900,
    axis: 'volume',
    variants: [v('vol-50', 12, 14900), v('vol-100', 6, 23900)],
    featured: true,
  },
  {
    key: 'perf-citrus',
    az: 'Sitrus ətri Səhər',
    cat: 'Kişi ətirləri',
    brand: 'Nəsimi',
    price: 11900,
    axis: 'volume',
    variants: [v('vol-50', 9, 11900), v('vol-100', 0, 18900)],
  },
  {
    key: 'perf-wood',
    az: 'Ağac ətri Meşə',
    en: 'Woody perfume Forest',
    cat: 'Kişi ətirləri',
    brand: 'Mərmər',
    price: 16900,
    compareAt: 19900,
    stock: 5,
  },
  {
    key: 'perf-sea',
    az: 'Dəniz ətri Xəzər',
    cat: 'Kişi ətirləri',
    brand: 'Mərmər',
    price: 12900,
    stock: 11,
  },
  {
    key: 'after-balm',
    az: 'Təraşdan sonra balzam',
    en: 'After shave balm',
    cat: 'Təraş sonrası',
    brand: 'Nəsimi',
    price: 3900,
    stock: 20,
  },
  {
    key: 'after-lotion',
    az: 'Təraşdan sonra losyon',
    cat: 'Təraş sonrası',
    brand: 'Bakı Klassik',
    price: 3400,
    stock: 18,
  },
  {
    key: 'after-set',
    az: 'Təraş dəsti Ustad',
    en: 'Shaving set Master',
    cat: 'Təraş sonrası',
    brand: 'Bakı Klassik',
    price: 9900,
    compareAt: 12900,
    stock: 6,
  },
  {
    key: 'belt-classic',
    az: 'Klassik dəri kəmər',
    en: 'Classic leather belt',
    cat: 'Kəmərlər',
    brand: 'Şirvan Dəri',
    price: 5900,
    axis: 'size',
    variants: [v('size-90', 10), v('size-100', 14), v('size-110', 0)],
    featured: true,
  },
  {
    key: 'belt-reversible',
    az: 'İki üzlü kəmər',
    cat: 'Kəmərlər',
    brand: 'Qafqaz Atelye',
    price: 6900,
    axis: 'size',
    variants: [v('size-90', 4), v('size-100', 6), v('size-110', 3)],
  },
  {
    key: 'belt-casual',
    az: 'Gündəlik parça kəmər',
    cat: 'Kəmərlər',
    brand: 'Sahil',
    price: 2900,
    stock: 22,
  },
  {
    key: 'tie-silk',
    az: 'İpək qalstuk Bakı',
    en: 'Silk tie Baku',
    cat: 'Qalstuk və düymələr',
    brand: 'Bakı Klassik',
    price: 4900,
    axis: 'color',
    variants: colors(9, 7, 5),
  },
  {
    key: 'tie-cufflinks',
    az: 'Manşet düymələri Gümüş',
    cat: 'Qalstuk və düymələr',
    brand: 'Mərmər',
    price: 5400,
    compareAt: 6900,
    stock: 8,
  },
  {
    key: 'tie-clip',
    az: 'Qalstuk sancağı',
    cat: 'Qalstuk və düymələr',
    brand: 'Mərmər',
    price: 2400,
    stock: 0,
  },
  {
    key: 'sun-aviator',
    az: 'Aviator günəş eynəyi',
    en: 'Aviator sunglasses',
    cat: 'Günəş eynəkləri',
    brand: 'Xəzər Saat',
    price: 8900,
    stock: 13,
  },
  {
    key: 'sun-classic',
    az: 'Klassik günəş eynəyi',
    cat: 'Günəş eynəkləri',
    brand: 'Sahil',
    price: 7400,
    axis: 'color',
    variants: colors(8, 5),
  },
  {
    key: 'pen-fountain',
    az: 'Tökülən mürəkkəbli qələm Elit',
    en: 'Elite fountain pen',
    cat: 'Qələmlər',
    brand: 'Bakı Klassik',
    price: 12900,
    stock: 7,
    featured: true,
  },
  {
    key: 'pen-ball',
    az: 'Metal tükənməz qələm',
    cat: 'Qələmlər',
    brand: 'Aran Studio',
    price: 2900,
    axis: 'color',
    variants: colors(30, 20, 0),
  },
  {
    key: 'pen-set',
    az: 'Qələm dəsti hədiyyə qutusunda',
    cat: 'Qələmlər',
    brand: 'Bakı Klassik',
    price: 18900,
    compareAt: 21900,
    stock: 4,
  },
  {
    key: 'note-leather',
    az: 'Dəri üzlü gündəlik',
    en: 'Leather-bound planner',
    cat: 'Bloknotlar və gündəliklər',
    brand: 'Şirvan Dəri',
    price: 4900,
    axis: 'color',
    variants: colors(16, 11),
  },
  {
    key: 'note-pocket',
    az: 'Cib bloknotu 3-lü',
    cat: 'Bloknotlar və gündəliklər',
    brand: 'Aran Studio',
    price: 1900,
    stock: 40,
  },
  {
    key: 'thermos-steel',
    az: 'Polad termos 500 ml',
    en: 'Steel thermos 500 ml',
    cat: 'Termoslar və qəhvə',
    brand: 'Sahil',
    price: 5900,
    axis: 'color',
    variants: colors(12, 9, 0),
  },
  {
    key: 'thermos-mug',
    az: 'Səyahət fincanı',
    cat: 'Termoslar və qəhvə',
    brand: 'Sahil',
    price: 3400,
    stock: 17,
  },
  {
    key: 'travel-kit',
    az: 'Səfər baxım dəsti',
    en: 'Travel grooming kit',
    cat: 'Səfər dəstləri',
    brand: 'Qafqaz Atelye',
    price: 7900,
    stock: 9,
  },
  {
    key: 'travel-organizer',
    az: 'Səfər təşkilatçısı',
    cat: 'Səfər dəstləri',
    brand: 'Qafqaz Atelye',
    price: 4500,
    compareAt: 5500,
    stock: 14,
  },
];
