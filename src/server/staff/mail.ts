import 'server-only';
import type { MailMessage } from '../mail';

/** Page paths that receive the token in the URL fragment (ADR-019 AR-8). The pages ship with M1 D. */
export const INVITE_PAGE = '/admin/davet';
export const RESET_PAGE = '/admin/sifre-berpasi';

const link = (origin: string, path: string, token: string) =>
  `${origin.replace(/\/+$/, '')}${path}#t=${token}`;

export function inviteMail(input: {
  to: string;
  fullName: string;
  adminOrigin: string;
  token: string;
}): MailMessage {
  return {
    to: input.to,
    subject: 'MAĞARA: admin hesabına dəvət',
    text: [
      `Salam ${input.fullName},`,
      '',
      'Sizi MAĞARA admin panelinə dəvət etdilər. Hesabı aktivləşdirmək üçün 72 saat ərzində bu keçiddən istifadə edin:',
      link(input.adminOrigin, INVITE_PAGE, input.token),
      '',
      'Keçid yalnız bir dəfə işləyir. Bu dəvəti gözləmirdinizsə, bu məktuba məhəl qoymayın.',
    ].join('\n'),
  };
}

export function resetMail(input: {
  to: string;
  fullName: string;
  adminOrigin: string;
  token: string;
}): MailMessage {
  return {
    to: input.to,
    subject: 'MAĞARA: admin şifrəsinin sıfırlanması',
    text: [
      `Salam ${input.fullName},`,
      '',
      'Admin hesabınızın şifrəsini sıfırlamaq üçün 1 saat ərzində bu keçiddən istifadə edin. Təsdiq üçün autentifikator kodu və ya bərpa kodu da lazımdır:',
      link(input.adminOrigin, RESET_PAGE, input.token),
      '',
      'Keçid yalnız bir dəfə işləyir. Bu sorğunu siz göndərməmisinizsə, bu məktuba məhəl qoymayın.',
    ].join('\n'),
  };
}

export function passwordChangedMail(input: { to: string; fullName: string }): MailMessage {
  return {
    to: input.to,
    subject: 'MAĞARA: admin şifrəniz dəyişdirildi',
    text: [
      `Salam ${input.fullName},`,
      '',
      'Admin hesabınızın şifrəsi dəyişdirildi və bütün aktiv sessiyalar bağlandı.',
      'Bunu siz etməmisinizsə, dərhal şirkət rəhbərliyinə bildirin.',
    ].join('\n'),
  };
}
