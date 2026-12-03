# Între noi — izolarea conturilor și expirări, 3 decembrie 2026

## Rezultat și sursă

**Acceptat pentru scenariile locale executate. Niciun defect de produs reprodus; codul aplicației nu a fost modificat.**

Bază: PR #58, `imobiliare-cluj-etapa-10-raport-axe`, commit `1cb2ddc78e98d179dafd21376cab497ccb4f52ed`. Lucru separat: `atlas/intre-isolation-20261203`. Nespus de pe `main`, aplicația găzduită, conturile SIWC și Twilio nu au fost modificate.

## Diferența față de probele existente

Cele zece teste Node/SQLite selectate acopereau deja proiecția publică, ciornele, fotografiile private și condiționale, telefonul după expirare, căutările salvate, citirile mesajelor și calendarul autorizat. Au trecut **10/10** pe baza de mai sus. Aceste probe apelează direct `handleApi` cu identități injectate în fixture SQLite în memorie.

Scenariul HTTP existent `server.spec.mjs` folosește un singur context request și îi schimbă rolul succesiv. Cele **două probe noi** din `tests/e2e/isolation-expiry.spec.mjs` păstrează simultan contexte request separate, fiecare cu propriul cookie jar, și execută API-ul real într-un Worker local, cu D1 local:

| Scenariu nou | Rezultat observat |
| --- | --- |
| Sesiuni separate: proprietar, cumpărător, moderator verificat neimplicat și anonim | Autosalvările rămân distincte; citirea/modificarea ciornei și fotografiilor altuia este refuzată; căutările nu pot fi șterse/marcate de alt cont; telefonul necesită acceptare și divulgare; mesajele, citirile, notificările și calendarul sunt limitate participanților. Antetele client care pretind altă identitate nu schimbă accesul. Blocarea ascunde telefonul și refuză mesajele noi. |
| Expirare D1 după acceptare, divulgare și mesaj | Anunțul dispare din feed/numărătoare/favorite; detaliul și fotografia publică răspund 404 inclusiv cu ETag anterior; telefonul este ascuns, iar mesajele, vizionările și contactele noi sunt refuzate. Istoricul conversației și accesul proprietarului la propriul anunț/fotografie rămân disponibile. |

Nu se pretinde că un calendar deja confirmat trebuie șters după expirarea anunțului. Testul verifică autorizarea participanților pentru calendar, fără a schimba politica istoricului.

## Izolarea și resetarea fixture-ului

- Configurația este `tests/e2e/wrangler.json`: Worker numai local, UUID D1 fictiv, fără preview/deploy. Gardul existent refuză hosturile externe, HTTPS și lipsa celor două marcaje de test.
- Fiecare scenariu începe prin `POST /__test/reset`, care golește și recreează datele DEMO. Scenariul API vechi, rulat după cele noi, trece pe propriul reset; expirarea nu persistă între scenarii.
- Numai proba de expirare folosește Wrangler D1 cu **`--local`**, configurația exactă de test și **`.wrangler/e2e` din acest checkout**. Helperul verifică numele, marcajele și UUID-ul configurației înainte de un UPDATE fix asupra unui singur anunț `DEMO-owner`. Comanda rulează fără shell și cu timeout de 30 s. Nu există rută HTTP nouă de control al timpului și nici modificare la Worker, seed sau autentificarea produsului.
- Toate contextele request sunt închise în `finally`. Serverul local este administrat de runnerul Playwright și nu reutilizează alt server (`reuseExistingServer:false`).

## Comenzi și probe

Mediu: MSI/Windows, Node 24.19.0, pnpm 11.25.0, instalare cu lockfile înghețat.

```sh
npx --yes pnpm@11.25.0 install --frozen-lockfile
node --test --test-name-pattern="public feed/detail|acceptance and phone|expiry and account|private images|conditional images|saved searches are private|incomplete editor drafts|editor buffer rejects|read receipts|waiting replies and calendar" tests/security.test.mjs
node --check tests/e2e/isolation-expiry.spec.mjs
npx --yes pnpm@11.25.0 exec eslint tests/e2e/isolation-expiry.spec.mjs
npx --yes pnpm@11.25.0 exec playwright test isolation-expiry.spec.mjs server.spec.mjs --project=chromium
```

Verificările inițiale ale celor două probe noi: **2/2 trecute, 4,0 s**. După observația CONTROL, contul neimplicat a fost schimbat din neconfirmat în moderatorul DEMO cu telefon verificat, iar decizia asupra vizionării este refuzată cu 404 la verificarea participantului. Comanda combinată cu fluxul HTTP existent a trecut **3/3 scenarii, 5,9 s**, inclusiv resetarea după proba de expirare. ESLint și verificarea sintactică au încheiat cu exit 0. Procesele proprii s-au încheiat; portul 4180 nu mai are listener după runner. Numele proiectului Playwright `chromium` este folosit doar pentru configurația runnerului; aceste teste folosesc `APIRequestContext`, **nu pornesc browserul**.

Logurile locale sunt în `outputs/atlas-isolation-20261203/`, ignorate în Git. Starea D1 locală rămâne ignorată în `.wrangler/e2e`. Nu se adaugă date de test sau credențiale în Git.

## Limite

Acesta este un control local al rutelor testate, cu identități fictive. Nu verifică două conturi SIWC găzduite, SMS real, concurență distribuită, interfață, dispozitive fizice ori accesibilitate. Nu reprezintă un audit exhaustiv sau o certificare de securitate. Nu a fost necesară o schimbare de produs, un build sau un deployment pentru aceste probe. Nu s-au rulat din nou cele 179 de teste istorice sau probele UI neschimbate.
