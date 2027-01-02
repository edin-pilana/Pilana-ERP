import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import { supabase } from '../../../utils/supabaseClient';

const jeQaTestniIdServer = (val) => {
    const s = String(val || '').toUpperCase().trim();
    if (!s) return false;
    return (
        /^QA\d*[-_]/i.test(s) ||
        /^OWNQA\d*[-_]/i.test(s) ||
        /^E2E[-_]/i.test(s) ||
        /^TEST[-_]/i.test(s) ||
        /^DEMO[-_]/i.test(s) ||
        s.includes('QA-TEST') ||
        s.includes('QA_TEST') ||
        s.includes('MOMENTIC QA')
    );
};

const jeQaTestniZapis = (row) => {
    if (!row || typeof row !== 'object') return false;
    return [row.id, row.paket_id, row.trupac_id, row.broj_veze, row.rn_id, row.otpremnica_broj, row.kupac_naziv, row.sumarija, row.naziv_proizvoda, row.opis].some(jeQaTestniIdServer);
};

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CONFIG_KEY = 'dnevni_pdf_email_izvjestaj';

// Pretvara BHS dijakritike u čiste ASCII ekvivalente za ugrađeni PDF Helvetica font (sprječava oštećene znakove u PDF-u)
const pdfSafe = (str) =>
    String(str ?? '')
        .replace(/č|ć/g, 'c')
        .replace(/Č|Ć/g, 'C')
        .replace(/š/g, 's')
        .replace(/Š/g, 'S')
        .replace(/ž/g, 'z')
        .replace(/Ž/g, 'Z')
        .replace(/đ/g, 'dj')
        .replace(/Đ/g, 'Dj')
        .replace(/[^\x20-\x7E]/g, ' ');

const fmtNum = (val, dec = 2) => {
    const n = Number(val || 0);
    const fixed = (Number.isFinite(n) ? n : 0).toFixed(dec);
    const [cijeli, decDio] = fixed.split('.');
    const saTackama = cijeli.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return dec > 0 ? `${saTackama},${decDio}` : saTackama;
};

const fmtDatumBHS = (iso) => {
    const parts = String(iso || '').slice(0, 10).split('-');
    return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}.` : iso;
};

const getSarajevoTodayIso = () => {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Sarajevo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).formatToParts(new Date());
        const y = parts.find((p) => p.type === 'year')?.value;
        const m = parts.find((p) => p.type === 'month')?.value;
        const d = parts.find((p) => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch {}
    return new Date().toISOString().slice(0, 10);
};

const izvuciIsoDatum = (primary, createdAt) => {
    const p = String(primary || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
    if (createdAt) {
        const c = String(createdAt).slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return c;
    }
    return '';
};

async function prikupiPodatkeDana(ciljniDatum) {
    const mjesecPrefix = ciljniDatum.slice(0, 7); // YYYY-MM

    const [
        firmaRes,
        trupciRes,
        prorezRes,
        paketiRes,
        otpRes,
        racuniRes,
        blagajnaRes,
        dnevnikRes,
        reklRes,
        susareRes,
    ] = await Promise.all([
        supabase.from('postavke_firme').select('*').eq('id', 1).maybeSingle(),
        supabase.from('trupci').select('id, sumarija, klasa, zapremina, kontrolna_zapremina, nabavna_vrijednost, datum_prijema, status, otpremnica_broj, created_at'),
        supabase.from('prorez_log').select('id, trupac_id, masina, zapremina, datum, created_at'),
        supabase.from('paketi').select('id, paket_id, naziv_proizvoda, kolicina_final, masina, status, broj_veze, rn_id, ai_sirovina_ids, datum_yyyy_mm, otpremnica_id, created_at'),
        supabase.from('otpremnice').select('id, kupac_naziv, datum, status, stavke_jsonb, created_at'),
        supabase.from('racuni').select('id, kupac_naziv, datum, ukupno_sa_pdv, ukupno_bez_pdv, valuta, status, created_at'),
        supabase.from('blagajna').select('id, tip, kategorija, iznos, datum, opis, created_at'),
        supabase.from('dnevnik_masine').select('id, modul, masina, zastoj_minuta, razlog_zastoja, datum, created_at'),
        supabase.from('reklamacije').select('id, kupac_naziv, paket_id, status, kolicina, created_at'),
        supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', 'susare_sarze').maybeSingle(),
    ]);

    const cisti = (arr) => (arr || []).filter((x) => !jeQaTestniZapis(x));
    const trupci = cisti(trupciRes.data);
    const prorez = cisti(prorezRes.data);
    const paketi = cisti(paketiRes.data);
    const otpremnice = cisti(otpRes.data);
    const racuni = cisti(racuniRes.data);
    const blagajna = cisti(blagajnaRes.data);
    const dnevnik = dnevnikRes.data || [];
    const reklamacije = cisti(reklRes.data);
    const susareLista = Array.isArray(susareRes.data?.postavke_jsonb?.lista) ? susareRes.data.postavke_jsonb.lista : [];

    const trupciMap = new Map(trupci.map((t) => [t.id, t]));

    // 1. PRIJEM DANAS
    const prijemDanas = trupci.filter((t) => izvuciIsoDatum(t.datum_prijema, t.created_at) === ciljniDatum);
    const prijemM3 = prijemDanas.reduce((s, t) => s + (parseFloat(t.kontrolna_zapremina || t.zapremina || 0) || 0), 0);
    const prijemNabavnaKM = prijemDanas.reduce((s, t) => s + (parseFloat(t.nabavna_vrijednost || 0) || 0), 0);
    const prijemDobavljaci = [...new Set(prijemDanas.map((t) => t.sumarija).filter(Boolean))];

    // 2. PROREZ DANAS & MTD
    const prorezDanas = prorez.filter((l) => izvuciIsoDatum(l.datum, l.created_at) === ciljniDatum);
    const prorezM3 = prorezDanas.reduce((s, l) => {
        const tr = trupciMap.get(l.trupac_id);
        return s + (parseFloat(tr?.kontrolna_zapremina || l.zapremina || tr?.zapremina || 0) || 0);
    }, 0);
    const prorezMtdM3 = prorez
        .filter((l) => izvuciIsoDatum(l.datum, l.created_at).startsWith(mjesecPrefix))
        .reduce((s, l) => {
            const tr = trupciMap.get(l.trupac_id);
            return s + (parseFloat(tr?.kontrolna_zapremina || l.zapremina || tr?.zapremina || 0) || 0);
        }, 0);

    // 3. PROIZVODNJA PILANA + DORADA DANAS & MTD
    const jePilanaPaket = (p) => {
        const m = String(p.masina || '').toUpperCase();
        const imaSir = Array.isArray(p.ai_sirovina_ids)
            ? p.ai_sirovina_ids.length > 0
            : typeof p.ai_sirovina_ids === 'string' && p.ai_sirovina_ids.replace(/[{}"[\]\s]/g, '').length > 0;
        return (m.includes('PILANA') || m.includes('BRENTA') || m === '') && !imaSir;
    };

    const paketiDanas = paketi.filter(
        (p) =>
            izvuciIsoDatum(p.datum_yyyy_mm, p.created_at) === ciljniDatum &&
            !String(p.paket_id || '').toUpperCase().endsWith('-R') &&
            String(p.status || '').toUpperCase() !== 'POVRAT_REKLAMACIJA'
    );
    const pilanaDanasM3 = paketiDanas.filter(jePilanaPaket).reduce((s, p) => s + (parseFloat(p.kolicina_final || 0) || 0), 0);
    const doradaDanasM3 = paketiDanas.filter((p) => !jePilanaPaket(p)).reduce((s, p) => s + (parseFloat(p.kolicina_final || 0) || 0), 0);
    const unikatniPaketiDanas = new Set(paketiDanas.map((p) => p.paket_id).filter(Boolean)).size;
    const randmanDanasProc = prorezM3 > 0 ? Math.min(99.9, (pilanaDanasM3 / prorezM3) * 100) : 0;

    // Proizvodnja po mašinama danas
    const poMasinamaMap = {};
    paketiDanas.forEach((p) => {
        const m = p.masina || 'PILANA';
        if (!poMasinamaMap[m]) poMasinamaMap[m] = { masina: m, paketiSet: new Set(), m3: 0 };
        if (p.paket_id) poMasinamaMap[m].paketiSet.add(p.paket_id);
        poMasinamaMap[m].m3 += parseFloat(p.kolicina_final || 0) || 0;
    });
    const poMasinamaLista = Object.values(poMasinamaMap)
        .map((x) => ({ masina: x.masina, paketa: x.paketiSet.size, m3: x.m3 }))
        .sort((a, b) => b.m3 - a.m3);

    const pilanaMtdM3 = paketi
        .filter((p) => izvuciIsoDatum(p.datum_yyyy_mm, p.created_at).startsWith(mjesecPrefix) && jePilanaPaket(p))
        .reduce((s, p) => s + (parseFloat(p.kolicina_final || 0) || 0), 0);

    // 4. OTPREMA, FAKTURISANJE I BLAGAJNA DANAS & MTD
    const otpDanas = otpremnice.filter((o) => {
        const st = String(o.status || '').toUpperCase();
        if (st === 'OBRISANO' || st === 'STORNIRANO') return false;
        return izvuciIsoDatum(o.datum, o.created_at) === ciljniDatum;
    });
    const otpDanasM3 = otpDanas.reduce((sum, o) => {
        const stavke = Array.isArray(o.stavke_jsonb) ? o.stavke_jsonb : [];
        return sum + stavke.reduce((s, st) => s + (parseFloat(st?.kolicina_obracun || st?.m3 || 0) || 0), 0);
    }, 0);

    const uKm = (r) => {
        const v = parseFloat(r.ukupno_sa_pdv || r.ukupno_bez_pdv || 0) || 0;
        return String(r.valuta || 'KM').toUpperCase() === 'EUR' ? v * 1.95583 : v;
    };
    const validniRacuni = racuni.filter((r) => !['STORNIRANO', 'OBRISANO'].includes(String(r.status || '').toUpperCase()));
    const racuniDanas = validniRacuni.filter((r) => izvuciIsoDatum(r.datum, r.created_at) === ciljniDatum);
    const fakturisanoDanasKM = racuniDanas.reduce((s, r) => s + uKm(r), 0);
    const fakturisanoMtdKM = validniRacuni
        .filter((r) => izvuciIsoDatum(r.datum, r.created_at).startsWith(mjesecPrefix))
        .reduce((s, r) => s + uKm(r), 0);

    const blagajnaDanas = blagajna.filter((b) => izvuciIsoDatum(b.datum, b.created_at) === ciljniDatum);
    const blagajnaUlazKM = blagajnaDanas.filter((b) => b.tip === 'ULAZ').reduce((s, b) => s + (parseFloat(b.iznos || 0) || 0), 0);
    const blagajnaIzlazKM = blagajnaDanas.filter((b) => b.tip === 'IZLAZ').reduce((s, b) => s + (parseFloat(b.iznos || 0) || 0), 0);

    // 5. LAGER TRENUTNO, ZASTOJI, SUŠARE I REKLAMACIJE
    const aktivniLagerPaketi = paketi.filter((p) => {
        if (p.otpremnica_id) return false;
        const st = String(p.status || '').toUpperCase();
        return !['ISPORUČENO', 'POTROŠENO_U_DORADI', 'POVRAT_REKLAMACIJA', 'OBRISANO'].includes(st) && (parseFloat(p.kolicina_final || 0) || 0) > 0;
    });
    const lagerPaketaM3 = aktivniLagerPaketi.reduce((s, p) => s + (parseFloat(p.kolicina_final || 0) || 0), 0);
    const lagerTrupacaM3 = trupci
        .filter((t) => String(t.status || '').toLowerCase() === 'na_lageru')
        .reduce((s, t) => s + (parseFloat(t.kontrolna_zapremina || t.zapremina || 0) || 0), 0);

    const zastojiDanas = dnevnik.filter((d) => izvuciIsoDatum(d.datum, d.created_at) === ciljniDatum && (parseFloat(d.zastoj_minuta || 0) || 0) > 0);
    const zastojiMinuta = zastojiDanas.reduce((s, d) => s + (parseFloat(d.zastoj_minuta || 0) || 0), 0);

    const spremneSusare = susareLista.filter((s) => s.status === 'U SUŠENJU' && s.plan_zavrsetak && s.plan_zavrsetak <= ciljniDatum);
    const aktivneSusare = susareLista.filter((s) => s.status === 'U SUŠENJU');
    const otvoreneReklamacije = reklamacije.filter((r) => String(r.status || '').toUpperCase() === 'NA ČEKANJU' || String(r.status || '').toUpperCase() === 'U OBRADI');

    return {
        nazivFirme: firmaRes.data?.app_name || 'TTM d.o.o.',
        ciljniDatum,
        datumBhs: fmtDatumBHS(ciljniDatum),
        prijem: { kom: prijemDanas.length, m3: prijemM3, nabavnaKM: prijemNabavnaKM, dobavljaci: prijemDobavljaci },
        prorez: { kom: prorezDanas.length, m3: prorezM3, mtdM3: prorezMtdM3 },
        proizvodnja: {
            paketa: unikatniPaketiDanas,
            pilanaM3: pilanaDanasM3,
            doradaM3: doradaDanasM3,
            randmanProc: randmanDanasProc,
            pilanaMtdM3,
            poMasinamaLista,
        },
        komercijala: {
            otpremnicaKom: otpDanas.length,
            otpremaM3: otpDanasM3,
            racunaKom: racuniDanas.length,
            fakturisanoKM: fakturisanoDanasKM,
            fakturisanoMtdKM,
            blagajnaUlazKM,
            blagajnaIzlazKM,
        },
        stanje: {
            lagerTrupacaM3,
            lagerPaketaM3,
            zastojiMinuta,
            zastojiRazlozi: zastojiDanas.slice(0, 3).map((z) => `${z.masina || z.modul}: ${z.zastoj_minuta} min (${z.razlog_zastoja || '-'})`),
            aktivneSusareKom: aktivneSusare.length,
            spremneSusareKom: spremneSusare.length,
            otvoreneReklamacijeKom: otvoreneReklamacije.length,
        },
    };
}

function generisiDirektorskiPdfBuffer(podaci) {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = 210;
    let y = 12;

    // 1. TAMNO ZAGLAVLJE (EXECUTIVE HEADER)
    doc.setFillColor(15, 23, 42);
    doc.rect(10, y, W - 20, 24, 'F');
    doc.setFillColor(16, 185, 129);
    doc.rect(10, y, 3.5, 24, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(pdfSafe(`${podaci.nazivFirme} — VECERNJI DIREKTORSKI IZVJESTAJ`), 18, y + 9.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text(pdfSafe(`Presjek proizvodnje, lagera, otpreme i finansija za dan: ${podaci.datumBhs}`), 18, y + 16.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(52, 211, 153);
    doc.text(pdfSafe(`DATUM: ${podaci.datumBhs}`), W - 15, y + 13, { align: 'right' });

    y += 30;

    // 2. 6 GLAVNIH KPI KARTICA (2 reda x 3 kolone)
    const kpiKartice = [
        {
            naslov: 'PRIJEM TRUPACA DANAS',
            vrijednost: `${fmtNum(podaci.prijem.m3, 2)} m3`,
            opis: `${podaci.prijem.kom} trupaca | ${fmtNum(podaci.prijem.nabavnaKM, 2)} KM`,
            boja: [59, 130, 246],
        },
        {
            naslov: 'PROREZ TRUPACA DANAS',
            vrijednost: `${fmtNum(podaci.prorez.m3, 2)} m3`,
            opis: `${podaci.prorez.kom} kom | Mjesec: ${fmtNum(podaci.prorez.mtdM3, 2)} m3`,
            boja: [239, 68, 68],
        },
        {
            naslov: 'IZLAZ PILANE & RANDMAN',
            vrijednost: `${fmtNum(podaci.proizvodnja.pilanaM3, 3)} m3`,
            opis: podaci.prorez.m3 > 0 ? `Randman danas: ${fmtNum(podaci.proizvodnja.randmanProc, 1)}%` : `Mjesec Pilana: ${fmtNum(podaci.proizvodnja.pilanaMtdM3, 2)} m3`,
            boja: [16, 185, 129],
        },
        {
            naslov: 'IZLAZ DORADE DANAS',
            vrijednost: `${fmtNum(podaci.proizvodnja.doradaM3, 3)} m3`,
            opis: `Ukupno paketa danas: ${podaci.proizvodnja.paketa}`,
            boja: [245, 158, 11],
        },
        {
            naslov: 'OTPREMA KUPCIMA DANAS',
            vrijednost: `${fmtNum(podaci.komercijala.otpremaM3, 3)} m3`,
            opis: `${podaci.komercijala.otpremnicaKom} otpremnica danas`,
            boja: [139, 92, 246],
        },
        {
            naslov: 'FAKTURISANO DANAS',
            vrijednost: `${fmtNum(podaci.komercijala.fakturisanoKM, 2)} KM`,
            opis: `${podaci.komercijala.racunaKom} rac. | Mjesec: ${fmtNum(podaci.komercijala.fakturisanoMtdKM, 2)} KM`,
            boja: [20, 184, 166],
        },
    ];

    const cardW = (W - 20 - 8) / 3;
    const cardH = 22;
    kpiKartice.forEach((k, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = 10 + col * (cardW + 4);
        const cy = y + row * (cardH + 4);

        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(cx, cy, cardW, cardH, 2, 2, 'FD');
        doc.setFillColor(k.boja[0], k.boja[1], k.boja[2]);
        doc.rect(cx, cy, 2.2, cardH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(pdfSafe(k.naslov), cx + 5, cy + 6);

        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfSafe(k.vrijednost), cx + 5, cy + 13.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(pdfSafe(k.opis), cx + 5, cy + 19);
    });

    y += cardH * 2 + 11;

    // 3. SEKCIJA: PROIZVODNJA PO MAŠINAMA DANAS
    doc.setFillColor(30, 41, 59);
    doc.rect(10, y, W - 20, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text('1. UCINAK PO MASINAMA DANAS', 14, y + 5.2);
    doc.text('BROJ PAKETA', 130, y + 5.2, { align: 'right' });
    doc.text('VOLUMEN (m3)', W - 14, y + 5.2, { align: 'right' });
    y += 7.5;

    const masineRedovi = podaci.proizvodnja.poMasinamaLista.slice(0, 7);
    if (masineRedovi.length === 0) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.rect(10, y, W - 20, 8, 'FD');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Danas nema evidentiranih novih paketa na masinama.', 14, y + 5.3);
        y += 8;
    } else {
        masineRedovi.forEach((m, idx) => {
            doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
            doc.setDrawColor(226, 232, 240);
            doc.rect(10, y, W - 20, 7.2, 'FD');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(15, 23, 42);
            doc.text(pdfSafe(m.masina), 14, y + 5);
            doc.setFont('helvetica', 'normal');
            doc.text(`${m.paketa} pak.`, 130, y + 5, { align: 'right' });
            doc.setFont('helvetica', 'bold');
            doc.text(`${fmtNum(m.m3, 3)} m3`, W - 14, y + 5, { align: 'right' });
            y += 7.2;
        });
    }

    y += 6;

    // 4. SEKCIJA: FINANSIJE, BLAGAJNA I STANJE LAGERA
    doc.setFillColor(30, 41, 59);
    doc.rect(10, y, W - 20, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text('2. BLAGAJNA, TRENUTNI LAGER I OPERATIVNI POKAZATELJI', 14, y + 5.2);
    doc.text('VRIJEDNOST / STANJE', W - 14, y + 5.2, { align: 'right' });
    y += 7.5;

    const bilansRedovi = [
        ['Blagajna danas — Ukupan ULAZ gotovine', `+ ${fmtNum(podaci.komercijala.blagajnaUlazKM, 2)} KM`],
        ['Blagajna danas — Ukupan IZLAZ / troskovi', `- ${fmtNum(podaci.komercijala.blagajnaIzlazKM, 2)} KM`],
        ['Trenutni Lager Trupaca na placu (raspoloziva sirovina)', `${fmtNum(podaci.stanje.lagerTrupacaM3, 2)} m3`],
        ['Trenutni Lager Gotovih Paketa (neisporucena roba)', `${fmtNum(podaci.stanje.lagerPaketaM3, 3)} m3`],
        [
            'Dobavljaci trupaca primljeni danas',
            podaci.prijem.dobavljaci.length > 0 ? podaci.prijem.dobavljaci.join(', ').slice(0, 65) : 'Bez prijema danas',
        ],
        [
            'Susare (aktivne komore / spremne za vadjenje)',
            `${podaci.stanje.aktivneSusareKom} aktivnih / ${podaci.stanje.spremneSusareKom} spremnih za vadjenje`,
        ],
        [
            'Zastoji masina danas / Otvorene reklamacije',
            `${fmtNum(podaci.stanje.zastojiMinuta, 0)} min zastoja / ${podaci.stanje.otvoreneReklamacijeKom} otvorenih reklamacija`,
        ],
    ];

    bilansRedovi.forEach(([opis, vrij], idx) => {
        doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
        doc.setDrawColor(226, 232, 240);
        doc.rect(10, y, W - 20, 7.5, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(pdfSafe(opis), 14, y + 5.1);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(pdfSafe(vrij), W - 14, y + 5.1, { align: 'right' });
        y += 7.5;
    });

    if (podaci.stanje.zastojiRazlozi.length > 0) {
        y += 4;
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(252, 165, 165);
        doc.roundedRect(10, y, W - 20, 14, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(185, 28, 28);
        doc.text('EVIDENTIRANI ZASTOJI DANAS:', 14, y + 5.5);
        doc.setFont('helvetica', 'normal');
        doc.text(pdfSafe(podaci.stanje.zastojiRazlozi.join('  |  ').slice(0, 115)), 14, y + 11);
        y += 16;
    }

    // FOOTER NA DNU JEDNE A4 STRANE
    doc.setDrawColor(203, 213, 225);
    doc.line(10, 281, W - 10, 281);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafe(`${podaci.nazivFirme} • Automatski Direktorski PDF Izvjestaj (1/1 stranica)`), 10, 286);
    doc.text(pdfSafe(`Generisano: ${new Date().toLocaleString('bs-BA', { timeZone: 'Europe/Sarajevo' })}`), W - 10, 286, { align: 'right' });

    return Buffer.from(doc.output('arraybuffer'));
}

async function posaljiEmailSaPdfom({ cfg, podaci, pdfBuffer, filename }) {
    const primaoci = String(cfg?.primaoci || process.env.REPORT_RECIPIENT_EMAIL || '')
        .split(/[,;\s]+/)
        .map((e) => e.trim())
        .filter((e) => e.includes('@'));

    if (primaoci.length === 0) {
        return { ok: false, error: 'Nije upisana nijedna e-mail adresa primaoca u postavkama.' };
    }

    const pdfBase64 = pdfBuffer.toString('base64');
    const subject = `${podaci.nazivFirme} — Direktorski PDF Izvještaj za ${podaci.datumBhs}`;
    const htmlBody = `
        <div style="font-family:Arial,sans-serif;max-width:620px;color:#0f172a;">
            <div style="background:#0f172a;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0;border-left:5px solid #10b981;">
                <h2 style="margin:0;font-size:18px;">${podaci.nazivFirme} — Večernji Direktorski Izvještaj</h2>
                <p style="margin:4px 0 0;color:#94a3b8;font-size:13px;">Datum izvještaja: <b>${podaci.datumBhs}</b> (PDF u prilogu — 1 A4 stranica)</p>
            </div>
            <div style="border:1px solid #e2e8f0;border-top:0;padding:18px 22px;border-radius:0 0 12px 12px;background:#f8fafc;">
                <p style="margin-top:0;font-size:14px;">Poštovani, u prilogu se nalazi kompletan direktorski PDF izvještaj za <b>${podaci.datumBhs}</b>:</p>
                <ul style="font-size:13px;line-height:1.7;padding-left:18px;">
                    <li><b>Prijem trupaca:</b> ${fmtNum(podaci.prijem.m3, 2)} m³ (${podaci.prijem.kom} kom)</li>
                    <li><b>Prorez trupaca:</b> ${fmtNum(podaci.prorez.m3, 2)} m³ (${podaci.prorez.kom} kom)</li>
                    <li><b>Izlaz Pilane / Dorade:</b> ${fmtNum(podaci.proizvodnja.pilanaM3, 3)} m³ / ${fmtNum(podaci.proizvodnja.doradaM3, 3)} m³</li>
                    <li><b>Otprema kupcima:</b> ${fmtNum(podaci.komercijala.otpremaM3, 3)} m³ (${podaci.komercijala.otpremnicaKom} otpremnica)</li>
                    <li><b>Fakturisano danas:</b> ${fmtNum(podaci.komercijala.fakturisanoKM, 2)} KM</li>
                    <li><b>Lager trenutno:</b> ${fmtNum(podaci.stanje.lagerTrupacaM3, 2)} m³ trupaca • ${fmtNum(podaci.stanje.lagerPaketaM3, 3)} m³ paketa</li>
                </ul>
            </div>
        </div>
    `;

    const provider = cfg?.provider || 'resend';
    const resendKey = String(cfg?.resendApiKey || process.env.RESEND_API_KEY || '').trim();
    const brevoKey = String(cfg?.brevoApiKey || process.env.BREVO_API_KEY || '').trim();
    const webhookUrl = String(cfg?.emailWebhookUrl || process.env.EMAIL_WEBHOOK_URL || '').trim();

    if (provider === 'resend' || (!brevoKey && !webhookUrl && resendKey)) {
        if (!resendKey) {
            return { ok: false, error: 'Nedostaje Resend API ključ (upišite ga u Podešavanjima -> Obavještenja -> E-mail PDF Izvještaj).' };
        }
        const fromAddr = String(cfg?.fromEmail || process.env.REPORT_FROM_EMAIL || 'Pilana ERP <onboarding@resend.dev>').trim();
        const r = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${resendKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                from: fromAddr,
                to: primaoci,
                subject,
                html: htmlBody,
                attachments: [{ filename, content: pdfBase64 }],
            }),
        });
        const rJson = await r.json().catch(() => ({}));
        if (!r.ok) {
            return { ok: false, error: rJson?.message || rJson?.error || `Resend HTTP ${r.status}` };
        }
        return { ok: true, provider: 'resend', id: rJson?.id, sentTo: primaoci };
    }

    if (provider === 'brevo' && brevoKey) {
        const senderEmail = String(cfg?.fromEmail || 'izvjestaji@ttmdoo.com').replace(/^.*<|>$/g, '').trim();
        const r = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'api-key': brevoKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                sender: { name: `${podaci.nazivFirme} ERP`, email: senderEmail },
                to: primaoci.map((email) => ({ email })),
                subject,
                htmlContent: htmlBody,
                attachment: [{ name: filename, content: pdfBase64 }],
            }),
        });
        const rJson = await r.json().catch(() => ({}));
        if (!r.ok) {
            return { ok: false, error: rJson?.message || `Brevo HTTP ${r.status}` };
        }
        return { ok: true, provider: 'brevo', sentTo: primaoci };
    }

    if (provider === 'webhook' && webhookUrl.startsWith('http')) {
        const r = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                to: primaoci,
                subject,
                html: htmlBody,
                filename,
                pdfBase64,
                datum: podaci.ciljniDatum,
            }),
        });
        if (!r.ok) return { ok: false, error: `Email Webhook HTTP ${r.status}` };
        return { ok: true, provider: 'webhook', sentTo: primaoci };
    }

    return {
        ok: false,
        error: 'Odaberite i popunite Resend API ključ, Brevo API ključ ili Email Webhook URL u postavkama.',
    };
}

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const download = searchParams.get('download') === '1';
        const ciljniDatum = searchParams.get('datum') || getSarajevoTodayIso();

        const podaci = await prikupiPodatkeDana(ciljniDatum);
        const pdfBuffer = generisiDirektorskiPdfBuffer(podaci);
        const filename = `Direktorski_Izvjestaj_TTM_${ciljniDatum}.pdf`;

        if (download) {
            return new NextResponse(pdfBuffer, {
                status: 200,
                headers: {
                    'Content-Type': 'application/pdf',
                    'Content-Disposition': `attachment; filename="${filename}"`,
                    'Cache-Control': 'no-store',
                },
            });
        }

        // Automatski poziv iz Vercel Cron-a svako veče
        const { data: cfgRow } = await supabase
            .from('ui_postavke')
            .select('postavke_jsonb')
            .eq('modul_ime', CONFIG_KEY)
            .maybeSingle();

        const cfg = cfgRow?.postavke_jsonb || {};
        if (cfg.omoguceno === false) {
            return NextResponse.json({ ok: true, skipped: true, reason: 'Automatski dnevni PDF mail je isključen u postavkama.' });
        }

        const sendRes = await posaljiEmailSaPdfom({ cfg, podaci, pdfBuffer, filename });
        if (sendRes.ok) {
            await supabase
                .from('ui_postavke')
                .upsert([{ modul_ime: CONFIG_KEY, postavke_jsonb: { ...cfg, zadnjeSlanje: new Date().toISOString(), zadnjiStatus: 'OK' } }], { onConflict: 'modul_ime' });
        }
        return NextResponse.json({ ...sendRes, datum: ciljniDatum, filename });
    } catch (err) {
        return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
}

export async function POST(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const ciljniDatum = body?.datum || getSarajevoTodayIso();

        const { data: cfgRow } = await supabase
            .from('ui_postavke')
            .select('postavke_jsonb')
            .eq('modul_ime', CONFIG_KEY)
            .maybeSingle();

        const cfg = { ...(cfgRow?.postavke_jsonb || {}), ...(body?.overrideCfg || {}) };
        const podaci = await prikupiPodatkeDana(ciljniDatum);
        const pdfBuffer = generisiDirektorskiPdfBuffer(podaci);
        const filename = `Direktorski_Izvjestaj_TTM_${ciljniDatum}.pdf`;

        const sendRes = await posaljiEmailSaPdfom({ cfg, podaci, pdfBuffer, filename });
        return NextResponse.json({ ...sendRes, datum: ciljniDatum, filename });
    } catch (err) {
        return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
}
