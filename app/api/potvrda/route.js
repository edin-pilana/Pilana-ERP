import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { supabase } from '../../utils/supabaseClient';
import {
    POTVRDE_MODUL_KEY,
    DOZVOLA_POTVRDA_PONUDE,
    DOZVOLA_POTVRDA_OTPREMNICE,
    izracunajTokenPotvrde,
    kljucPotvrdeDokumenta,
} from '../../utils/digitalnaPotvrdaHelpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function izracunajSha256Dokumenta(tip, doc) {
    const kanonski = JSON.stringify({
        tip,
        id: doc?.id || '',
        kupac: doc?.kupac_naziv || '',
        datum: doc?.datum || '',
        ukupno_sa_pdv: doc?.ukupno_sa_pdv ?? null,
        valuta: doc?.valuta ?? null,
        stavke: (doc?.stavke_jsonb || []).map((s) => ({
            sifra: s.sifra || s.paket_id || '',
            naziv: s.naziv || '',
            kol: s.kolicina_obracun ?? s.kolicina_unos ?? s.kolicina ?? 0,
            jm: s.jm_obracun || s.jm_unos || s.jm || '',
            ukupno: s.ukupno ?? null,
        })),
    });
    return crypto.createHash('sha256').update(kanonski).digest('hex');
}

async function ucitajMapuPotvrda() {
    const { data } = await supabase
        .from('ui_postavke')
        .select('postavke_jsonb')
        .eq('modul_ime', POTVRDE_MODUL_KEY)
        .maybeSingle();
    return data?.postavke_jsonb && typeof data.postavke_jsonb === 'object'
        ? data.postavke_jsonb
        : {};
}

async function dohvatiDokument(tip, id) {
    const cleanTip = String(tip || '').toLowerCase() === 'ponuda' ? 'ponuda' : 'otpremnica';
    const tabela = cleanTip === 'ponuda' ? 'ponude' : 'otpremnice';
    const { data, error } = await supabase.from(tabela).select('*').eq('id', id).maybeSingle();
    return { cleanTip, tabela, doc: data, error };
}

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const all = searchParams.get('all') === '1';
        if (all) {
            const mapa = await ucitajMapuPotvrda();
            return NextResponse.json({ ok: true, potvrde: mapa });
        }

        const tip = searchParams.get('tip') || '';
        const id = String(searchParams.get('id') || '').trim();
        const token = String(searchParams.get('t') || '').trim();

        if (!tip || !id) {
            return NextResponse.json({ ok: false, error: 'Nedostaje tip ili broj dokumenta.' }, { status: 400 });
        }

        const cleanTip = String(tip).toLowerCase() === 'ponuda' ? 'ponuda' : 'otpremnica';
        const ocekivaniToken = izracunajTokenPotvrde(cleanTip, id);
        if (token !== ocekivaniToken) {
            return NextResponse.json({ ok: false, error: 'Nevažeći sigurnosni link dokumenta.' }, { status: 403 });
        }

        const [{ doc, error }, firmaRes, mapa] = await Promise.all([
            dohvatiDokument(cleanTip, id),
            supabase.from('postavke_firme').select('*').eq('id', 1).maybeSingle(),
            ucitajMapuPotvrda(),
        ]);

        if (error || !doc) {
            return NextResponse.json({ ok: false, error: 'Dokument nije pronađen u sistemu.' }, { status: 404 });
        }

        const kljuc = kljucPotvrdeDokumenta(cleanTip, doc.id);
        const sha256 = izracunajSha256Dokumenta(cleanTip, doc);
        const challenge = crypto.randomBytes(24).toString('base64url');

        return NextResponse.json({
            ok: true,
            tip: cleanTip,
            dokument: {
                id: doc.id,
                kupac_naziv: doc.kupac_naziv,
                datum: doc.datum,
                rok_vazenja: doc.rok_vazenja || null,
                status: doc.status,
                valuta: doc.valuta || 'KM',
                ukupno_bez_pdv: doc.ukupno_bez_pdv || null,
                ukupno_sa_pdv: doc.ukupno_sa_pdv || null,
                depozit: doc.depozit || null,
                paritet: doc.paritet || null,
                nacin_placanja: doc.nacin_placanja || null,
                vozac: doc.vozac || null,
                registracija: doc.registracija || null,
                broj_veze: doc.broj_veze || null,
                napomena: doc.napomena || '',
                stavke_jsonb: Array.isArray(doc.stavke_jsonb) ? doc.stavke_jsonb : [],
            },
            firma: {
                naziv: firmaRes.data?.app_name || 'TTM d.o.o.',
                adresa: firmaRes.data?.adresa || '',
                telefon: firmaRes.data?.telefon || '',
                email: firmaRes.data?.email || '',
            },
            potvrda: mapa[kljuc] || null,
            sha256,
            challenge,
        });
    } catch (err) {
        return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
}

export async function POST(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const cleanTip = String(body?.tip || '').toLowerCase() === 'ponuda' ? 'ponuda' : 'otpremnica';
        const id = String(body?.id || '').trim();
        const internaPotvrda = body?.nacin === 'INTERNA_POTVRDA_ERP';

        if (!id) {
            return NextResponse.json({ ok: false, error: 'Nedostaje ID dokumenta.' }, { status: 400 });
        }

        if (!internaPotvrda) {
            const ocekivaniToken = izracunajTokenPotvrde(cleanTip, id);
            if (String(body?.token || '').trim() !== ocekivaniToken) {
                return NextResponse.json({ ok: false, error: 'Sigurnosni token nije ispravan.' }, { status: 403 });
            }
        } else {
            // Provjera ovlaštenja u bazi radnika za internu ERP potvrdu (Superadmin ili radnik kojeg je Superadmin ovlastio u Podešavanjima!)
            const potrebnaDozvola = cleanTip === 'ponuda' ? DOZVOLA_POTVRDA_PONUDE : DOZVOLA_POTVRDA_OTPREMNICE;
            const korUsername = String(body?.korisnikUsername || '').trim().toLowerCase();
            const korIme = String(body?.potvrdioIme || '').trim();
            let dbRadnik = null;
            if (korUsername) {
                const { data: rByUser } = await supabase.from('radnici').select('ime_prezime, username, uloga, dozvole').eq('username', korUsername).maybeSingle();
                dbRadnik = rByUser;
            }
            if (!dbRadnik && korIme) {
                const { data: rByName } = await supabase.from('radnici').select('ime_prezime, username, uloga, dozvole').eq('ime_prezime', korIme).maybeSingle();
                dbRadnik = rByName;
            }
            if (!dbRadnik) {
                return NextResponse.json({ ok: false, error: 'Korisnik nije prepoznat u bazi radnika.' }, { status: 403 });
            }
            const jeSuper = String(dbRadnik.uloga || '').toLowerCase().trim() === 'superadmin';
            const imaDozvolu = Array.isArray(dbRadnik.dozvole) && dbRadnik.dozvole.includes(potrebnaDozvola);
            if (!jeSuper && !imaDozvolu) {
                return NextResponse.json(
                    { ok: false, error: `Nemate ovlaštenje "${potrebnaDozvola}". Ovlaštenje dodjeljuje Superadmin u Podešavanjima -> Radnici & Dozvole.` },
                    { status: 403 }
                );
            }
        }

        const imePotpisnika = String(body?.potvrdioIme || '').trim();
        if (imePotpisnika.length < 2) {
            return NextResponse.json({ ok: false, error: 'Upišite ime i prezime osobe koja potvrđuje dokument.' }, { status: 400 });
        }

        const { doc, tabela, error } = await dohvatiDokument(cleanTip, id);
        if (error || !doc) {
            return NextResponse.json({ ok: false, error: 'Dokument nije pronađen.' }, { status: 404 });
        }

        const fwd = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
        const ipAdresa = String(fwd).split(',')[0].trim() || 'Nepoznata IP';
        const userAgent = request.headers.get('user-agent') || body?.userAgent || 'Nepoznat uređaj';
        const sha256 = izracunajSha256Dokumenta(cleanTip, doc);

        const zapisPotvrde = {
            tip_dokumenta: cleanTip,
            dokument_id: doc.id,
            kupac_naziv: doc.kupac_naziv || '',
            potvrdio_ime: imePotpisnika,
            nacin_potvrde: internaPotvrda
                ? 'INTERNA_POTVRDA_ERP'
                : body?.webauthnCredentialId
                    ? 'BIOMETRIJA_TELEFONA_WEBAUTHN'
                    : 'SVOJERUCNI_POTPIS_NA_EKRANU',
            webauthn_credential_id: body?.webauthnCredentialId || null,
            webauthn_tip: body?.webauthnAuthenticatorAttachment || null,
            potpis_slika: body?.potpisDataUrl ? String(body.potpisDataUrl).slice(0, 120000) : null,
            napomena_kupca: String(body?.napomena || '').trim().slice(0, 500),
            kontakt_oznaka: String(body?.kontaktOznaka || '').trim(),
            ip_adresa: ipAdresa,
            uredjaj_os_browser: String(userAgent).slice(0, 320),
            ekran: String(body?.ekran || '').slice(0, 40),
            vremenska_zona: String(body?.vremenskaZona || '').slice(0, 60),
            sha256_dokumenta: sha256,
            vrijeme_potvrde: new Date().toISOString(),
        };

        const mapa = await ucitajMapuPotvrda();
        const kljuc = kljucPotvrdeDokumenta(cleanTip, doc.id);
        const novaMapa = { ...mapa, [kljuc]: zapisPotvrde };

        const { error: upErr } = await supabase
            .from('ui_postavke')
            .upsert([{ modul_ime: POTVRDE_MODUL_KEY, postavke_jsonb: novaMapa }], { onConflict: 'modul_ime' });

        if (upErr) {
            return NextResponse.json({ ok: false, error: upErr.message }, { status: 500 });
        }

        // Ako je ponuda bila "NA ODLUČIVANJU", automatski je prebaci u "POTVRĐENA"
        if (cleanTip === 'ponuda' && doc.status === 'NA ODLUČIVANJU') {
            await supabase.from(tabela).update({ status: 'POTVRĐENA' }).eq('id', doc.id);
        }

        const metodaOpis =
            zapisPotvrde.nacin_potvrde === 'BIOMETRIJA_TELEFONA_WEBAUTHN'
                ? 'Biometrija / šifra mobitela (WebAuthn)'
                : zapisPotvrde.nacin_potvrde === 'INTERNA_POTVRDA_ERP'
                    ? 'Interna potvrda u ERP-u'
                    : 'Potpis prstom na mobitelu';

        await supabase.from('sistem_audit_log').insert([{
            korisnik: imePotpisnika,
            akcija: internaPotvrda ? 'INTERNA_POTVRDA_DOKUMENTA' : 'DIGITALNA_POTVRDA_KUPCA',
            nivo_alarma: internaPotvrda ? 'INFO' : 'ŽUTO',
            detalji: `${cleanTip === 'ponuda' ? 'Ponuda' : 'Otpremnica'} ${doc.id} (${doc.kupac_naziv}) je POTVRĐENA I PRIHVAĆENA! Potvrdio: ${imePotpisnika} • Metoda: ${metodaOpis}${internaPotvrda ? '' : ` • IP: ${ipAdresa}`}.`,
        }]);

        return NextResponse.json({ ok: true, potvrda: zapisPotvrde });
    } catch (err) {
        return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
}
