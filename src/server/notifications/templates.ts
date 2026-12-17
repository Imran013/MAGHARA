import 'server-only';
import type { MailMessage } from '../mail';

type MailLocale = 'az' | 'en';
const asMailLocale = (v: string | undefined): MailLocale => (v === 'en' ? 'en' : 'az');

export const ORDER_MAIL_TEMPLATES = [
  'order_received',
  'payment_confirmed',
  'payment_failed',
  'order_shipped',
  'order_delivered',
  'order_cancelled',
  'order_refunded',
] as const;
export type OrderMailTemplate = (typeof ORDER_MAIL_TEMPLATES)[number];

export const isOrderMailTemplate = (v: string): v is OrderMailTemplate =>
  (ORDER_MAIL_TEMPLATES as readonly string[]).includes(v);

/** Account order page (signed-in owner) and the guest lookup page. Paths match src/app routes. */
const ACCOUNT_ORDER_PAGE = '/hesab/sifarisler';
const GUEST_LOOKUP_PAGE = '/sifaris-axtar';

const url = (origin: string, locale: MailLocale, path: string) =>
  `${origin.replace(/\/+$/, '')}${locale === 'en' ? '/en' : ''}${path}`;

interface Copy {
  readonly subject: string;
  readonly lines: readonly string[];
}

const COPY: Record<MailLocale, Record<OrderMailTemplate, (n: string) => Copy>> = {
  az: {
    order_received: (n) => ({
      subject: `MAĞARA: sifarişiniz qəbul edildi (${n})`,
      lines: [`Sifarişiniz ${n} qəbul edildi. Ödənişi tamamladıqdan sonra təsdiq göndərəcəyik.`],
    }),
    payment_confirmed: (n) => ({
      subject: `MAĞARA: ödəniş təsdiqləndi (${n})`,
      lines: [`${n} nömrəli sifarişin ödənişi təsdiqləndi. Sifarişi hazırlamağa başlayırıq.`],
    }),
    payment_failed: (n) => ({
      subject: `MAĞARA: ödəniş alınmadı (${n})`,
      lines: [
        `${n} nömrəli sifarişin ödənişi alınmadı. Sifariş səhifəsindən yenidən cəhd edə bilərsiniz.`,
      ],
    }),
    order_shipped: (n) => ({
      subject: `MAĞARA: sifarişiniz yoldadır (${n})`,
      lines: [`${n} nömrəli sifarişiniz çatdırılma üçün yola çıxdı.`],
    }),
    order_delivered: (n) => ({
      subject: `MAĞARA: sifarişiniz çatdırıldı (${n})`,
      lines: [`${n} nömrəli sifarişiniz çatdırıldı. Bizi seçdiyiniz üçün təşəkkür edirik.`],
    }),
    order_cancelled: (n) => ({
      subject: `MAĞARA: sifariş ləğv edildi (${n})`,
      lines: [`${n} nömrəli sifariş ləğv edildi.`],
    }),
    order_refunded: (n) => ({
      subject: `MAĞARA: geri ödəniş (${n})`,
      lines: [
        `${n} nömrəli sifariş üzrə geri ödəniş başladıldı. Məbləğ bank qaydasına uyğun hesabınıza qayıdacaq.`,
      ],
    }),
  },
  en: {
    order_received: (n) => ({
      subject: `MAĞARA: we received your order (${n})`,
      lines: [`We received order ${n}. We will send a confirmation once payment is complete.`],
    }),
    payment_confirmed: (n) => ({
      subject: `MAĞARA: payment confirmed (${n})`,
      lines: [`Payment for order ${n} is confirmed. We are starting to prepare it.`],
    }),
    payment_failed: (n) => ({
      subject: `MAĞARA: payment was not completed (${n})`,
      lines: [`Payment for order ${n} was not completed. You can try again from the order page.`],
    }),
    order_shipped: (n) => ({
      subject: `MAĞARA: your order is on its way (${n})`,
      lines: [`Order ${n} is on its way to you.`],
    }),
    order_delivered: (n) => ({
      subject: `MAĞARA: your order was delivered (${n})`,
      lines: [`Order ${n} was delivered. Thank you for choosing us.`],
    }),
    order_cancelled: (n) => ({
      subject: `MAĞARA: order cancelled (${n})`,
      lines: [`Order ${n} was cancelled.`],
    }),
    order_refunded: (n) => ({
      subject: `MAĞARA: refund (${n})`,
      lines: [
        `A refund for order ${n} has started. The amount returns to your account per your bank's timing.`,
      ],
    }),
  },
};

/** Neutral greeting only: contact names on guest orders are unverified user input. */
export function renderOrderMail(input: {
  template: OrderMailTemplate;
  to: string;
  locale: string | undefined;
  orderNumber: string;
  appOrigin: string;
  /** Signed-in owner gets the account page; guests get the lookup page. */
  hasAccount: boolean;
}): MailMessage {
  const locale = asMailLocale(input.locale);
  const copy = COPY[locale][input.template](input.orderNumber);
  const link = input.hasAccount
    ? url(input.appOrigin, locale, `${ACCOUNT_ORDER_PAGE}/${input.orderNumber}`)
    : url(input.appOrigin, locale, GUEST_LOOKUP_PAGE);
  return {
    to: input.to,
    subject: copy.subject,
    text: [locale === 'en' ? 'Hello,' : 'Salam,', '', ...copy.lines, '', link].join('\n'),
  };
}
