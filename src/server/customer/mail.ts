import 'server-only';
import type { MailMessage } from '../mail';

/** Storefront pages that receive the token in the URL fragment (SEC-30). Pages ship with M1 D. */
export const VERIFY_PAGE = '/hesab/tesdiq';
export const RESET_PAGE = '/hesab/sifre-berpasi';
export const EMAIL_CHANGE_PAGE = '/hesab/email-deyisimi';
export const LOGIN_PAGE = '/hesab/daxil-ol';

export type MailLocale = 'az' | 'en';
export const asMailLocale = (v: string | undefined): MailLocale => (v === 'en' ? 'en' : 'az');

const greet = (name: string | null, locale: MailLocale) => {
  const word = locale === 'en' ? 'Hello' : 'Salam';
  return name === null ? `${word},` : `${word} ${name},`;
};

/** ADR-022: az is unprefixed, en lives under `/en`; the link must land on the recipient's language. */
const link = (origin: string, locale: MailLocale, path: string, token?: string) =>
  `${origin.replace(/\/+$/, '')}${locale === 'en' ? '/en' : ''}${path}${token === undefined ? '' : `#t=${token}`}`;

interface Who {
  to: string;
  /** Pass the stored name only for a VERIFIED address; otherwise null (neutral greeting). */
  fullName: string | null;
  locale: MailLocale;
}

/** Neutral greeting: the verification mail goes to an unverified address, so no user-supplied name. */
export function verifyMail(
  input: Omit<Who, 'fullName'> & { appOrigin: string; token: string },
): MailMessage {
  const url = link(input.appOrigin, input.locale, VERIFY_PAGE, input.token);
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: confirm your email address',
        text: [
          'Hello,',
          '',
          'Confirm your email address within 24 hours using this link:',
          url,
          '',
          'The link works once. If you did not create an account, ignore this message.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: e-poçt ünvanınızı təsdiqləyin',
        text: [
          'Salam,',
          '',
          'E-poçt ünvanınızı 24 saat ərzində bu keçidlə təsdiqləyin:',
          url,
          '',
          'Keçid yalnız bir dəfə işləyir. Hesabı siz yaratmamısınızsa, bu məktuba məhəl qoymayın.',
        ].join('\n'),
      };
}

/** Sent to an existing account when someone registers with its address (SEC-25). */
export function accountExistsMail(input: Who & { appOrigin: string }): MailMessage {
  const login = link(input.appOrigin, input.locale, LOGIN_PAGE);
  const reset = link(input.appOrigin, input.locale, RESET_PAGE);
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: someone tried to register with your address',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Someone tried to create an account with this email address, but an account already exists.',
          `Sign in: ${login}`,
          `Forgot your password: ${reset}`,
          '',
          'If this was not you, no action is needed.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: ünvanınızla qeydiyyat cəhdi',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Kimsə bu e-poçt ünvanı ilə hesab yaratmağa çalışdı, lakin hesab artıq mövcuddur.',
          `Daxil olun: ${login}`,
          `Şifrəni unutmusunuz: ${reset}`,
          '',
          'Bu, siz deyilsinizsə, heç nə etməyə ehtiyac yoxdur.',
        ].join('\n'),
      };
}

export function resetMail(input: Who & { appOrigin: string; token: string }): MailMessage {
  const url = link(input.appOrigin, input.locale, RESET_PAGE, input.token);
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: reset your password',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Reset your password within 1 hour using this link:',
          url,
          '',
          'The link works once. If you did not request this, ignore this message.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: şifrənin sıfırlanması',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Şifrənizi 1 saat ərzində bu keçidlə sıfırlayın:',
          url,
          '',
          'Keçid yalnız bir dəfə işləyir. Bu sorğunu siz göndərməmisinizsə, bu məktuba məhəl qoymayın.',
        ].join('\n'),
      };
}

export function passwordChangedMail(input: Who): MailMessage {
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: your password was changed',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Your password was changed and all sessions were signed out.',
          'If this was not you, reset your password immediately.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: şifrəniz dəyişdirildi',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Şifrəniz dəyişdirildi və bütün sessiyalar bağlandı.',
          'Bunu siz etməmisinizsə, şifrənizi dərhal sıfırlayın.',
        ].join('\n'),
      };
}

/** Sent to the pre-anonymisation address after the deletion committed (SEC-31). */
export function accountDeletedMail(input: Who): MailMessage {
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: your account was deleted',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Your account was deleted and your personal data was anonymised. All sessions were signed out.',
          'Order records needed for accounting are kept without your contact details.',
          'If this was not you, contact us immediately.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: hesabınız silindi',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Hesabınız silindi və şəxsi məlumatlarınız anonimləşdirildi. Bütün sessiyalar bağlandı.',
          'Mühasibat üçün lazım olan sifariş qeydləri əlaqə məlumatlarınız olmadan saxlanılır.',
          'Bunu siz etməmisinizsə, dərhal bizimlə əlaqə saxlayın.',
        ].join('\n'),
      };
}

/** Sent to the NEW address with the confirmation link; neutral greeting (address not yet proven). */
export function emailChangeMail(
  input: Omit<Who, 'fullName'> & { appOrigin: string; token: string },
): MailMessage {
  const url = link(input.appOrigin, input.locale, EMAIL_CHANGE_PAGE, input.token);
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: confirm your new email address',
        text: [
          'Hello,',
          '',
          'Confirm this address as your new account email within 24 hours using this link:',
          url,
          '',
          'The link works once. If you did not request this, ignore this message.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: yeni e-poçt ünvanınızı təsdiqləyin',
        text: [
          'Salam,',
          '',
          'Bu ünvanı hesabınızın yeni e-poçtu kimi 24 saat ərzində bu keçidlə təsdiqləyin:',
          url,
          '',
          'Keçid yalnız bir dəfə işləyir. Bunu siz istəməmisinizsə, bu məktuba məhəl qoymayın.',
        ].join('\n'),
      };
}

/** Sent to the OLD address when a change is requested (the new address is not repeated). */
export function emailChangeRequestedMail(input: Who): MailMessage {
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: email change requested',
        text: [
          greet(input.fullName, input.locale),
          '',
          'A change of your account email address was requested. It takes effect only after the new address is confirmed.',
          'If this was not you, change your password immediately.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: e-poçt dəyişikliyi sorğusu',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Hesabınızın e-poçt ünvanının dəyişdirilməsi tələb olundu. Dəyişiklik yalnız yeni ünvan təsdiqləndikdən sonra qüvvəyə minir.',
          'Bunu siz etməmisinizsə, şifrənizi dərhal dəyişdirin.',
        ].join('\n'),
      };
}

/** Sent to the OLD address after the change committed. */
export function emailChangedMail(input: Who): MailMessage {
  return input.locale === 'en'
    ? {
        to: input.to,
        subject: 'MAĞARA: your account email was changed',
        text: [
          greet(input.fullName, input.locale),
          '',
          'The email address of your account was changed and all sessions were signed out.',
          'If this was not you, contact us immediately.',
        ].join('\n'),
      }
    : {
        to: input.to,
        subject: 'MAĞARA: hesabınızın e-poçt ünvanı dəyişdirildi',
        text: [
          greet(input.fullName, input.locale),
          '',
          'Hesabınızın e-poçt ünvanı dəyişdirildi və bütün sessiyalar bağlandı.',
          'Bunu siz etməmisinizsə, dərhal bizimlə əlaqə saxlayın.',
        ].join('\n'),
      };
}
