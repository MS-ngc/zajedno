# Plan do prave aplikacije

Cilj: aplikacija koja lokalno radi stvarno, s jednim pravim korisnikom (Marko) i izmišljenim ostalim vozačima i putnicima. Pravila rada su u `CLAUDE.md`, pod "Kako se aplikacija sada koristi".

Redoslijed je prijedlog; Marko odlučuje. Svaki komad dobiva svoj `SPEC-slice-N.md` prije gradnje.

| Komad | Sadržaj | Stanje |
|---|---|---|
| 1 | Poklapanje u bazi, ekran pretrage i rezultata | Gotovo (7. 12. 2026.) |
| 2 | Prijava e-mailom i lozinkom, profil (ime; za vozača auto i registracija), pravila pristupa po korisniku | Gotovo (7. 12. 2026.) |
| 2b | Detalji vožnje (klik na karticu): shematska karta, ukrcaj, iskrcaj s hodom do cilja, mjesta, cijena | Gotovo (8. 12. 2026.) |
| 3 | Vožnja na datum (slobodna mjesta po danu, vozač može otkazati jedan dan), objava rute (Nova ruta) s pravom pretragom adresa i kartom, prave adrese i u pretrazi | Gotovo (8. 12. 2026.), u dijelovima 3a, 3b i 3c (`SPEC-slice-3.md`) |
| 4 | Gumb "Pošalji zahtjev" na detaljima vožnje, zahtjevi i odobravanje u oba smjera (15 min, odbijanje, istek), testna ploča "Simuliraj vozača" | Gotovo (8. 12. 2026.), u dijelovima 4a i 4b (`SPEC-slice-4.md`) |
| 5 | Današnja vožnja: statusi (krenuo, blizu, na točki), kraj vožnje, putnici koji nisu došli, testna ploča "Simuliraj vožnju" | Specifikacija napisana (`SPEC-slice-5.md`), gradi se u dijelovima 5a (vozač) i 5b (putnik). 5a izgrađen 8. 12. 2026. |

## Otvorena pitanja za Marka

- **Hod od iskrcaja** na kartici rezultata: poredak koristi ukupni hod, a kartica pokazuje samo hod do ukrcaja. Detalji vožnje sada pokazuju oba hoda; treba li i kartica?
- **Vožnja na datum prije zahtjeva:** model sada ima jedan broj slobodnih mjesta za sve dane. Zahtjevi (komad 4) trebaju mjesta po datumu, zato je komad 3 prije njih.

## Kasnije, izvan opsega dok Marko ne kaže drugačije

Ocjene vožnje, prijava problema, obavijesti, objava na internetu, više pravih korisnika, pravna pitanja (naknada, gotovina, privatnost), provjera vozača, odluka PWA ili nativna aplikacija (lokacija u pozadini, obavijesti na iPhoneu).

## Tehničke napomene

- Pretraga adresa: Photon (OpenStreetMap), jer javni Nominatim ne dopušta automatsko dovršavanje dok korisnik tipka. Karta: OpenStreetMap pločice. Za jednog korisnika lokalno oboje je besplatno i bez ključa.
- Pretraga adresa šalje upisani tekst vanjskom poslužitelju (Photon). Za lokalno testiranje to je u redu; prije pravih korisnika treba provjeriti uvjete i privatnost.
