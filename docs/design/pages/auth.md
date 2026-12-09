# Authentication (`/daxil-ol`, `/qeydiyyat`, `/sifreni-berpa-et`)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## Layout
Light surface, single centred form in `--mg-container-narrow` capped at 440px (left-aligned content inside). Desktop >=1024: two columns, form left, dark arch panel right (decorative image, `aria-hidden`, hidden below 1024). Minimal header (wordmark + back link "Mağazaya qayıt").

## Sign in
H1 "Daxil ol". Fields: E-poçt, Şifrə (show/hide toggle, paste allowed, `autocomplete="current-password"`). Link "Şifrəni unutdum". Primary "Daxil ol". Below: "Hesabınız yoxdur? Qeydiyyatdan keçin". Guest checkout link when arriving from checkout: "Qeydiyyatsız davam et".
Errors: generic "E-poçt və ya şifrə yanlışdır." (no enumeration); lockout/rate limit "Çox sayda cəhd edildi. {n} dəqiqədən sonra yenidən cəhd edin."; server error alert.

## Register
H1 "Qeydiyyat". Fields: Ad, Soyad, E-poçt, Telefon (könüllü), Şifrə (hint "Ən azı 8 simvol", live strength text not colour-only), consent checkbox for terms/privacy (required). Primary "Hesab yarat". After submit: page state "E-poçtunuzu yoxlayın" with the address, "Təsdiq e-poçtunu yenidən göndər" (cooldown timer text) if verification is enabled by architecture/security.
Errors: "Bu e-poçt ilə hesab artıq mövcuddur. Daxil olun." only if security-engineer approves disclosure; else send generic "Təsdiq e-poçtu göndərildi."; "Şifrə ən azı 8 simvol olmalıdır."; "Ad sahəsi boş ola bilməz."

## Password reset
Step 1 H1 "Şifrəni bərpa et": E-poçt + "Bərpa linki göndər"; always shows "Bu e-poçt qeydiyyatdadırsa, bərpa linki göndərildi." Step 2 (token link): new password + confirm, "Şifrəni yenilə"; invalid/expired token: "Link etibarsızdır və ya müddəti bitib." + "Yeni link tələb et".

## States
Loading: button loading. Success redirect to previous page or `/hesab`. Already signed in: redirect to `/hesab`.
## A11y
Correct `autocomplete` (username/email, current-password, new-password); no CAPTCHA puzzle (WCAG 3.3.8); error summary; focus first invalid field.
