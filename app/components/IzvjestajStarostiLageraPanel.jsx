"use client";
import React, { useState, useEffect, useMemo } from 'react';
import { toLocalIso, parseISODateLocal, prikazDatumaBHS, formatBrojBHS, escapeHtml } from '../utils/dateHelpers';
import { printDokument } from '../utils/printHelpers';
import { exportToExcel } from '../utils/exportHelpers';
import { ucitajRemindersConfig } from '../utils/smartReminders';
import { Printer, Download, AlertTriangle, Clock, PackageCheck } from 'lucide-react';

const izracunajCijenuPoM3 = (kat, deb, sir, duz) => {
    let cijenaPoM3 = parseFloat(kat?.cijena || 580);
    const katJm = String(kat?.default_jedinica || 'm3').toLowerCase();
    if (kat && katJm !== 'm3' && deb > 0 && sir > 0 && duz > 0) {
        const vol1Kom = (deb / 100) * (sir / 100) * (duz / 100);
        if (katJm === 'kom' && vol1Kom > 0) cijenaPoM3 = cijenaPoM3 / vol1Kom;
        else if (katJm === 'm1' && (duz / 100) > 0 && vol1Kom > 0) cijenaPoM3 = (cijenaPoM3 * (duz / 100)) / vol1Kom;
        else if (katJm === 'm2' && ((sir / 100) * (duz / 100)) > 0 && vol1Kom > 0) cijenaPoM3 = (cijenaPoM3 * (sir / 100) * (duz / 100)) / vol1Kom;
    }
    return cijenaPoM3;
};

export default function IzvjestajStarostiLageraPanel({ paketi = [], katalog = [], aktivniNalozi = [] }) {
    const [filterGrupa, setFilterGrupa] = useState('SVE'); // 'SVE' | 'STARI_60' | 'MRTVI_90' | 'SLOBODNI' | 'MIN_ZALIHE'
    const [minCfg, setMinCfg] = useState({ minZalihaGlobalM3: 0, artikliMinM3: {} });

    useEffect(() => {
        ucitajRemindersConfig().then((cfg) => {
            if (cfg) setMinCfg(cfg);
        }).catch(() => {});
    }, []);

    const danasIso = toLocalIso(new Date());
    const danasMs = parseISODateLocal(danasIso).getTime();

    const rnMap = useMemo(() => new Map((aktivniNalozi || []).map((n) => [n.id, n])), [aktivniNalozi]);

    const aktivniPaketiAnaliza = useMemo(() => {
        const mapa = {};
        (paketi || []).forEach((p) => {
            if (p.otpremnica_id) return;
            const st = String(p.status || '').toUpperCase().trim();
            if (st === 'ISPORUČENO' || st === 'POTROŠENO_U_DORADI' || st === 'POVRAT_REKLAMACIJA' || st === 'OBRISANO') return;
            const m3 = parseFloat(p.kolicina_final || 0) || 0;
            if (m3 <= 0.0001) return;

            const pid = String(p.paket_id || p.id);
            let dIso = String(p.datum_yyyy_mm || p.datum || '').slice(0, 10);
            if (!dIso && p.created_at) {
                const dt = new Date(p.created_at);
                if (!isNaN(dt.getTime())) dIso = toLocalIso(dt);
            }
            if (!dIso || dIso.length < 10) dIso = danasIso;

            const deb = parseFloat(p.debljina || 0);
            const sir = parseFloat(p.sirina || 0);
            const duz = parseFloat(p.duzina || 0);
            const kat =
                katalog.find((k) => k.sifra === p.sifra_proizvoda) ||
                katalog.find((k) => k.naziv === p.naziv_proizvoda && parseFloat(k.visina || 0) === deb && parseFloat(k.sirina || 0) === sir && parseFloat(k.duzina || 0) === duz) ||
                katalog.find((k) => k.naziv === p.naziv_proizvoda);

            const cijenaM3 = izracunajCijenuPoM3(kat, deb, sir, duz);
            const rnId = p.rn_id || (p.broj_veze && p.broj_veze !== 'SLOBODNA_ROBA' ? p.broj_veze : '');
            const kupac = rnId ? (rnMap.get(rnId)?.kupac_naziv || rnId) : 'SLOBODNA ROBA (Za prodaju)';

            if (!mapa[pid]) {
                const starostDana = Math.max(0, Math.round((danasMs - parseISODateLocal(dIso).getTime()) / 86400000));
                let kategorijaStarosti = '0–30 dana';
                if (starostDana > 90) kategorijaStarosti = '90+ dana (Mrtvi lager)';
                else if (starostDana > 60) kategorijaStarosti = '61–90 dana';
                else if (starostDana > 30) kategorijaStarosti = '31–60 dana';

                mapa[pid] = {
                    paket_id: pid,
                    naziv_proizvoda: p.naziv_proizvoda || 'Rezana građa',
                    sifra: kat?.sifra || p.sifra_proizvoda || '',
                    dimenzije: deb > 0 && sir > 0 && duz > 0 ? `${deb}×${sir}×${duz} cm` : '—',
                    datum_ulaza: dIso,
                    starostDana,
                    kategorijaStarosti,
                    namjena: kupac,
                    jeSlobodan: !rnId,
                    masina: p.masina || 'Lager',
                    oznake: Array.isArray(p.oznake) ? p.oznake.join(', ') : '',
                    m3: 0,
                    vrijednostKM: 0,
                };
            }
            mapa[pid].m3 += m3;
            mapa[pid].vrijednostKM += m3 * cijenaM3;
        });

        return Object.values(mapa)
            .map((x) => ({
                ...x,
                m3: parseFloat(x.m3.toFixed(3)),
                vrijednostKM: parseFloat(x.vrijednostKM.toFixed(2)),
            }))
            .sort((a, b) => b.starostDana - a.starostDana || b.m3 - a.m3);
    }, [paketi, katalog, rnMap, danasIso, danasMs]);

    const kpi = useMemo(() => {
        const init = () => ({ count: 0, m3: 0, km: 0 });
        const b0_30 = init();
        const b31_60 = init();
        const b61_90 = init();
        const b90_plus = init();
        const ukupno = init();

        aktivniPaketiAnaliza.forEach((p) => {
            ukupno.count += 1; ukupno.m3 += p.m3; ukupno.km += p.vrijednostKM;
            const bucket = p.starostDana > 90 ? b90_plus : p.starostDana > 60 ? b61_90 : p.starostDana > 30 ? b31_60 : b0_30;
            bucket.count += 1; bucket.m3 += p.m3; bucket.km += p.vrijednostKM;
        });

        return { ukupno, b0_30, b31_60, b61_90, b90_plus };
    }, [aktivniPaketiAnaliza]);

    // Analiza minimalnih zaliha po artiklima kataloga
    const niskeZaliheLista = useMemo(() => {
        const poArtikluM3 = {};
        const poArtikluSlobodnoM3 = {};
        aktivniPaketiAnaliza.forEach((p) => {
            const key = p.sifra || p.naziv_proizvoda;
            poArtikluM3[key] = (poArtikluM3[key] || 0) + p.m3;
            if (p.jeSlobodan) poArtikluSlobodnoM3[key] = (poArtikluSlobodnoM3[key] || 0) + p.m3;
        });

        const globalMin = parseFloat(minCfg?.minZalihaGlobalM3 || 0) || 0;
        const mapaMin = minCfg?.artikliMinM3 || {};

        return (katalog || [])
            .map((k) => {
                const trenutnaM3 = parseFloat(((poArtikluM3[k.sifra] || 0) + (poArtikluM3[k.naziv] || 0)).toFixed(3));
                const slobodnaM3 = parseFloat(((poArtikluSlobodnoM3[k.sifra] || 0) + (poArtikluSlobodnoM3[k.naziv] || 0)).toFixed(3));
                const pragM3 = mapaMin[k.sifra] !== undefined ? parseFloat(mapaMin[k.sifra]) || 0 : globalMin;
                const nedostajeM3 = Math.max(0, parseFloat((pragM3 - trenutnaM3).toFixed(3)));
                return {
                    sifra: k.sifra,
                    naziv: k.naziv,
                    dimenzije: `${k.visina || 0}×${k.sirina || 0}×${k.duzina || 0} cm`,
                    trenutnaM3,
                    slobodnaM3,
                    pragM3,
                    nedostajeM3,
                    ispodPraga: pragM3 > 0 ? trenutnaM3 < pragM3 : trenutnaM3 <= 0,
                };
            })
            .filter((x) => (x.pragM3 > 0 ? x.trenutnaM3 < x.pragM3 : x.trenutnaM3 <= 0))
            .sort((a, b) => b.nedostajeM3 - a.nedostajeM3 || a.trenutnaM3 - b.trenutnaM3);
    }, [katalog, aktivniPaketiAnaliza, minCfg]);

    const filtriranaListaPaketa = useMemo(() => {
        if (filterGrupa === 'STARI_60') return aktivniPaketiAnaliza.filter((p) => p.starostDana > 60);
        if (filterGrupa === 'MRTVI_90') return aktivniPaketiAnaliza.filter((p) => p.starostDana > 90);
        if (filterGrupa === 'SLOBODNI') return aktivniPaketiAnaliza.filter((p) => p.jeSlobodan);
        return aktivniPaketiAnaliza;
    }, [aktivniPaketiAnaliza, filterGrupa]);

    const stampajPdfIzvjestaj = () => {
        if (filterGrupa === 'MIN_ZALIHE') {
            const redovi = niskeZaliheLista.slice(0, 35).map((r, i) => `
                <tr>
                    <td>${i + 1}.</td>
                    <td><b>${escapeHtml(r.sifra)}</b></td>
                    <td>${escapeHtml(r.naziv)}</td>
                    <td style="text-align:center;">${escapeHtml(r.dimenzije)}</td>
                    <td class="num">${r.trenutnaM3.toFixed(3)} m³</td>
                    <td class="num">${r.slobodnaM3.toFixed(3)} m³</td>
                    <td class="num">${r.pragM3 > 0 ? `${r.pragM3.toFixed(3)} m³` : '0,000 m³ (Prazno)'}</td>
                    <td class="num"><b>${r.nedostajeM3 > 0 ? `-${r.nedostajeM3.toFixed(3)} m³` : 'NEMA NA STANJU'}</b></td>
                </tr>
            `).join('');
            const html = `
                <div class="info-grid">
                    <div class="info-col-left"><h4>Izvještaj o Niskim i Minimalnim Zalihama</h4><h2>Stanje na dan: ${escapeHtml(prikazDatumaBHS(danasIso))}</h2></div>
                    <div class="info-col-right"><p>Artikala za dopunu: <b>${niskeZaliheLista.length}</b></p><p>Ukupno aktivni lager: <b>${kpi.ukupno.m3.toFixed(3)} m³</b></p></div>
                </div>
                <table>
                    <thead><tr><th>#</th><th>Šifra</th><th>Artikal</th><th style="text-align:center;">Dimenzije</th><th class="num">Ukupno Lager</th><th class="num">Slobodno</th><th class="num">Min. Prag</th><th class="num">Status / Fali</th></tr></thead>
                    <tbody>${redovi}</tbody>
                </table>
            `;
            printDokument('IZVJEŠTAJ MINIMALNIH ZALIHA', `MIN-LAGER-${danasIso}`, prikazDatumaBHS(danasIso), html, '#dc2626');
            return;
        }

        const redovi = filtriranaListaPaketa.slice(0, 32).map((p, i) => `
            <tr>
                <td>${i + 1}.</td>
                <td><b>${escapeHtml(p.paket_id)}</b></td>
                <td>${escapeHtml(p.naziv_proizvoda)} (${escapeHtml(p.dimenzije)})</td>
                <td>${escapeHtml(p.namjena)}</td>
                <td style="text-align:center;">${escapeHtml(prikazDatumaBHS(p.datum_ulaza))}</td>
                <td class="num"><b>${p.starostDana} d</b></td>
                <td class="num">${p.m3.toFixed(3)} m³</td>
                <td class="num">${p.vrijednostKM.toFixed(2)} KM</td>
            </tr>
        `).join('');

        const html = `
            <div class="info-grid">
                <div class="info-col-left">
                    <h4>Izvještaj Starosti Zaliha ("Mrtvi Lager" & Vezani Kapital)</h4>
                    <h2>Presjek na dan: ${escapeHtml(prikazDatumaBHS(danasIso))}</h2>
                    <p>0–30d: <b>${kpi.b0_30.m3.toFixed(2)} m³</b> • 31–60d: <b>${kpi.b31_60.m3.toFixed(2)} m³</b> • 61–90d: <b>${kpi.b61_90.m3.toFixed(2)} m³</b> • 90+d: <b>${kpi.b90_plus.m3.toFixed(2)} m³</b></p>
                </div>
                <div class="info-col-right">
                    <p>Ukupno na lageru: <b>${kpi.ukupno.count} paketa (${kpi.ukupno.m3.toFixed(3)} m³)</b></p>
                    <p>Ukupna procijenjena vrijednost: <b>${kpi.ukupno.km.toFixed(2)} KM</b></p>
                    <p>Stari/Mrtvi lager (60+ dana): <b>${(kpi.b61_90.km + kpi.b90_plus.km).toFixed(2)} KM</b></p>
                </div>
            </div>
            <table>
                <thead><tr><th>#</th><th>Paket</th><th>Proizvod & Dimenzije</th><th>Kupac / Namjena</th><th style="text-align:center;">Ulaz</th><th class="num">Starost</th><th class="num">Volumen</th><th class="num">Vrijednost</th></tr></thead>
                <tbody>${redovi}</tbody>
            </table>
        `;
        printDokument('IZVJEŠTAJ STAROSTI LAGERA', `STAROST-${danasIso}`, prikazDatumaBHS(danasIso), html, '#d97706');
    };

    const izveziUExcel = () => {
        if (filterGrupa === 'MIN_ZALIHE') {
            exportToExcel({
                filename: `Izvjestaj_Minimalne_Zalihe_${danasIso}`,
                sheetName: 'Minimalne Zalihe',
                title: `Izvještaj Niskih i Minimalnih Zaliha (${prikazDatumaBHS(danasIso)})`,
                columns: [
                    { key: 'sifra', label: 'Šifra', width: 105 },
                    { key: 'naziv', label: 'Artikal', width: 200 },
                    { key: 'dimenzije', label: 'Dimenzije', width: 120 },
                    { key: 'trenutnaM3', label: 'Na Stanju (m³)', type: 'number', width: 115 },
                    { key: 'slobodnaM3', label: 'Slobodno (m³)', type: 'number', width: 115 },
                    { key: 'pragM3', label: 'Min. Prag (m³)', type: 'number', width: 115 },
                    { key: 'nedostajeM3', label: 'Nedostaje (m³)', type: 'number', width: 115 },
                ],
                rows: niskeZaliheLista,
            });
            return;
        }
        exportToExcel({
            filename: `Izvjestaj_Starost_Lagera_${danasIso}`,
            sheetName: 'Starost Lagera',
            title: `Izvještaj Starosti Zaliha na Lageru (${prikazDatumaBHS(danasIso)})`,
            columns: [
                { key: 'paket_id', label: 'Paket ID', width: 115 },
                { key: 'naziv_proizvoda', label: 'Proizvod', width: 195 },
                { key: 'dimenzije', label: 'Dimenzije', width: 120 },
                { key: 'namjena', label: 'Kupac / Namjena', width: 185 },
                { key: 'datum_ulaza', label: 'Datum Ulaza', width: 105 },
                { key: 'starostDana', label: 'Starost (dana)', type: 'number', width: 105 },
                { key: 'kategorijaStarosti', label: 'Starosna Grupa', width: 150 },
                { key: 'm3', label: 'Volumen (m³)', type: 'number', width: 110 },
                { key: 'vrijednostKM', label: 'Vrijednost (KM)', type: 'number', width: 125 },
            ],
            rows: filtriranaListaPaketa,
        });
    };

    return (
        <div data-testid="izvjestaj-starosti-lagera-panel" className="space-y-6 animate-in fade-in">
            {/* KPI STAROSNE GRUPE */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-theme-card p-4 rounded-2xl border border-emerald-500/40 shadow-lg">
                    <span className="text-[10px] text-emerald-400 uppercase font-black block">🟢 0–30 Dana (Svježe)</span>
                    <div className="text-xl font-black text-theme-text mt-1">{formatBrojBHS(kpi.b0_30.m3, 3)} m³</div>
                    <span className="text-[10px] text-theme-muted">{kpi.b0_30.count} pak. • {formatBrojBHS(kpi.b0_30.km, 2)} KM</span>
                </div>
                <div className="bg-theme-card p-4 rounded-2xl border border-sky-500/40 shadow-lg">
                    <span className="text-[10px] text-sky-400 uppercase font-black block">🔵 31–60 Dana</span>
                    <div className="text-xl font-black text-theme-text mt-1">{formatBrojBHS(kpi.b31_60.m3, 3)} m³</div>
                    <span className="text-[10px] text-theme-muted">{kpi.b31_60.count} pak. • {formatBrojBHS(kpi.b31_60.km, 2)} KM</span>
                </div>
                <div className="bg-theme-card p-4 rounded-2xl border border-amber-500/50 shadow-lg">
                    <span className="text-[10px] text-amber-400 uppercase font-black block">🟠 61–90 Dana (Usporeno)</span>
                    <div className="text-xl font-black text-amber-400 mt-1">{formatBrojBHS(kpi.b61_90.m3, 3)} m³</div>
                    <span className="text-[10px] text-theme-muted">{kpi.b61_90.count} pak. • {formatBrojBHS(kpi.b61_90.km, 2)} KM</span>
                </div>
                <div className="bg-theme-card p-4 rounded-2xl border-2 border-red-500/60 shadow-lg">
                    <span className="text-[10px] text-red-400 uppercase font-black block">🔴 90+ Dana (Mrtvi Lager)</span>
                    <div className="text-xl font-black text-red-400 mt-1">{formatBrojBHS(kpi.b90_plus.m3, 3)} m³</div>
                    <span className="text-[10px] text-theme-muted">{kpi.b90_plus.count} pak. • {formatBrojBHS(kpi.b90_plus.km, 2)} KM</span>
                </div>
                <div className="bg-theme-card p-4 rounded-2xl border border-purple-500/50 shadow-lg">
                    <span className="text-[10px] text-purple-400 uppercase font-black block">⚠️ Niske / Prazne Zalihe</span>
                    <div className="text-xl font-black text-purple-300 mt-1">{niskeZaliheLista.length} artikala</div>
                    <span className="text-[10px] text-theme-muted">Ispod min. praga ili 0 m³</span>
                </div>
            </div>

            {/* FILTERI & DUGMAD ZA ŠTAMPU NA 1 STRANI */}
            <div className="bg-theme-card p-4 rounded-2xl border border-theme-border shadow-xl flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                    {[
                        { id: 'SVE', lbl: `📦 Svi paketi (${aktivniPaketiAnaliza.length})` },
                        { id: 'STARI_60', lbl: `🟠 Stari lager 60+ dana (${kpi.b61_90.count + kpi.b90_plus.count})` },
                        { id: 'MRTVI_90', lbl: `🔴 Mrtvi lager 90+ dana (${kpi.b90_plus.count})` },
                        { id: 'SLOBODNI', lbl: '🆓 Slobodna roba za prodaju' },
                        { id: 'MIN_ZALIHE', lbl: `⚠️ Minimalne / Niske zalihe (${niskeZaliheLista.length})` },
                    ].map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            onClick={() => setFilterGrupa(f.id)}
                            className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase border transition-all ${
                                filterGrupa === f.id
                                    ? 'bg-amber-600 text-white border-amber-400 shadow-md'
                                    : 'bg-theme-panel text-theme-muted border-theme-border hover:text-theme-text'
                            }`}
                        >
                            {f.lbl}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={stampajPdfIzvjestaj}
                        className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase flex items-center gap-1.5 shadow-lg"
                    >
                        <Printer size={14} /> Štampaj PDF Izvještaj (1 str.)
                    </button>
                    <button
                        type="button"
                        onClick={izveziUExcel}
                        className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-black uppercase flex items-center gap-1.5 shadow-lg"
                    >
                        <Download size={14} /> Excel
                    </button>
                </div>
            </div>

            {/* TABELA */}
            {filterGrupa === 'MIN_ZALIHE' ? (
                <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-xl">
                    <h3 className="text-xs font-black uppercase text-purple-400 mb-4 flex items-center gap-2">
                        <AlertTriangle size={15} /> Artikli Kataloga Ispod Minimalne Zalihe ili Bez Stanja ({niskeZaliheLista.length})
                    </h3>
                    <div className="overflow-x-auto max-h-[480px] custom-scrollbar">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-theme-panel text-slate-400 uppercase text-[10px] sticky top-0">
                                <tr>
                                    <th className="p-3">Šifra</th>
                                    <th className="p-3">Naziv Artikla</th>
                                    <th className="p-3 text-center">Dimenzije</th>
                                    <th className="p-3 text-right">Ukupno na Lageru</th>
                                    <th className="p-3 text-right">Slobodno za Prodaju</th>
                                    <th className="p-3 text-right">Min. Prag</th>
                                    <th className="p-3 text-right">Nedostaje</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-theme-border">
                                {niskeZaliheLista.length === 0 ? (
                                    <tr><td colSpan="7" className="p-8 text-center text-emerald-400">Svi artikli kataloga su iznad minimalne zalihe! ✅</td></tr>
                                ) : niskeZaliheLista.map((r) => (
                                    <tr key={r.sifra} className="hover:bg-theme-panel/60">
                                        <td className="p-3 font-mono font-black text-amber-400">{r.sifra}</td>
                                        <td className="p-3 font-bold text-theme-text">{r.naziv}</td>
                                        <td className="p-3 text-center font-mono text-slate-300">{r.dimenzije}</td>
                                        <td className="p-3 text-right font-mono text-theme-text">{formatBrojBHS(r.trenutnaM3, 3)} m³</td>
                                        <td className="p-3 text-right font-mono text-sky-400">{formatBrojBHS(r.slobodnaM3, 3)} m³</td>
                                        <td className="p-3 text-right font-mono text-slate-400">{r.pragM3 > 0 ? `${formatBrojBHS(r.pragM3, 3)} m³` : '—'}</td>
                                        <td className="p-3 text-right font-black text-red-400">
                                            {r.nedostajeM3 > 0 ? `-${formatBrojBHS(r.nedostajeM3, 3)} m³` : '0,000 m³ na stanju'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className="bg-theme-card p-6 rounded-2xl border border-theme-border shadow-xl">
                    <h3 className="text-xs font-black uppercase text-amber-400 mb-4 flex items-center gap-2">
                        <Clock size={15} /> Pregled Starosti Paketa na Lageru i Vezanog Kapitala ({filtriranaListaPaketa.length})
                    </h3>
                    <div className="overflow-x-auto max-h-[500px] custom-scrollbar">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-theme-panel text-slate-400 uppercase text-[10px] sticky top-0">
                                <tr>
                                    <th className="p-3">Paket ID</th>
                                    <th className="p-3">Proizvod & Dimenzije</th>
                                    <th className="p-3">Kupac / Namjena</th>
                                    <th className="p-3 text-center">Datum Ulaza</th>
                                    <th className="p-3 text-center">Starost</th>
                                    <th className="p-3 text-right">Volumen</th>
                                    <th className="p-3 text-right">Vrijednost (KM)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-theme-border">
                                {filtriranaListaPaketa.length === 0 ? (
                                    <tr><td colSpan="7" className="p-8 text-center text-slate-400 italic">Nema paketa u odabranoj starosnoj grupi. ✅</td></tr>
                                ) : filtriranaListaPaketa.map((p) => (
                                    <tr key={p.paket_id} className="hover:bg-theme-panel/60">
                                        <td className="p-3 font-mono font-black text-theme-accent">{p.paket_id}</td>
                                        <td className="p-3">
                                            <div className="font-black text-theme-text">{p.naziv_proizvoda}</div>
                                            <div className="text-[10px] text-amber-400 font-mono">{p.dimenzije}{p.oznake ? ` • ${p.oznake}` : ''}</div>
                                        </td>
                                        <td className="p-3">
                                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border ${p.jeSlobodan ? 'bg-sky-500/15 text-sky-300 border-sky-500/40' : 'bg-purple-500/15 text-purple-300 border-purple-500/40'}`}>
                                                {p.namjena}
                                            </span>
                                        </td>
                                        <td className="p-3 text-center font-mono text-slate-300">{prikazDatumaBHS(p.datum_ulaza)}</td>
                                        <td className="p-3 text-center">
                                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                                p.starostDana > 90
                                                    ? 'bg-red-500/20 text-red-400 border-red-500/50'
                                                    : p.starostDana > 60
                                                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                                        : p.starostDana > 30
                                                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                                                            : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                                            }`}>
                                                {p.starostDana} dana
                                            </span>
                                        </td>
                                        <td className="p-3 text-right font-mono font-black text-emerald-400">{formatBrojBHS(p.m3, 3)} m³</td>
                                        <td className="p-3 text-right font-mono font-bold text-theme-text">{formatBrojBHS(p.vrijednostKM, 2)} KM</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
