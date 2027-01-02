"use client";
import React, { useState, useEffect, useMemo } from 'react';
import { Flame, Wrench, Plus, CheckCircle2, Trash2, Printer, X } from 'lucide-react';
import { supabase } from '../utils/supabaseClient';
import { toast } from 'sonner';
import { toLocalIso, parseISODateLocal, prikazDatumaBHS, formatBrojBHS, escapeHtml } from '../utils/dateHelpers';
import { printDokument } from '../utils/printHelpers';
import MasterSearch from './MasterSearch';
import DatumInput from './DatumInput';

const SUSARE_KEY = 'susare_sarze';
const SERVIS_KEY = 'servis_masina_pila';

export default function SusareServisPanel({ user }) {
    const [subTab, setSubTab] = useState('susare'); // 'susare' | 'servis'
    const [loading, setLoading] = useState(true);

    // Sušare state (SAMO ULAZ U KOMORU + ZAVRŠETAK SUŠENJA — bez dnevnog upisa sondi!)
    const [sarze, setSarze] = useState([]);
    const [paketiLager, setPaketiLager] = useState([]);
    const [pretragaPaketa, setPretragaPaketa] = useState('');
    const [odabraniPaketiSarze, setOdabraniPaketiSarze] = useState([]);
    const [novaSarza, setNovaSarza] = useState({
        komora: 'SUŠARA 1',
        datum_ulaska: toLocalIso(new Date()),
        plan_zavrsetak: toLocalIso(new Date(Date.now() + 7 * 86400000)),
        pocetna_vlaga: '38',
        ciljna_vlaga: '10',
        napomena: '',
    });

    // Modal za završetak ciklusa sušenja (upisuje se samo završna vlaga pri vađenju)
    const [zavrsetakModal, setZavrsetakModal] = useState(null); // { sarza, zavrsna_vlaga, datum_zavrsetka, oznaciKdNaLageru, napomena_izlaz }

    // Servis mašina & oštrenje pila state
    const [masine, setMasine] = useState([]);
    const [prorezLog, setProrezLog] = useState([]);
    const [servisZapisi, setServisZapisi] = useState([]);
    const [noviServis, setNoviServis] = useState({
        masina: '',
        tip: 'OŠTRENJE / ZAMJENA PILE',
        interval_m3: '50',
        interval_dana: '14',
        napomena: '',
    });

    const ucitajSve = async () => {
        setLoading(true);
        try {
            const [sRes, srvRes, pkRes, mRes, prRes] = await Promise.all([
                supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', SUSARE_KEY).maybeSingle(),
                supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', SERVIS_KEY).maybeSingle(),
                supabase.from('paketi').select('id, paket_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_final, status, otpremnica_id, oznake').is('otpremnica_id', null).gt('kolicina_final', 0).limit(600),
                supabase.from('masine').select('id, naziv').order('naziv'),
                supabase.from('prorez_log').select('masina, zapremina, datum, created_at').limit(1500),
            ]);

            setSarze(Array.isArray(sRes.data?.postavke_jsonb?.lista) ? sRes.data.postavke_jsonb.lista : []);
            setServisZapisi(Array.isArray(srvRes.data?.postavke_jsonb?.lista) ? srvRes.data.postavke_jsonb.lista : []);

            const pkMap = {};
            (pkRes.data || []).forEach((p) => {
                if (!p.paket_id) return;
                const st = String(p.status || '').toUpperCase();
                if (st === 'POTROŠENO_U_DORADI' || st === 'POVRAT_REKLAMACIJA') return;
                if (!pkMap[p.paket_id]) {
                    pkMap[p.paket_id] = {
                        paket_id: p.paket_id,
                        naziv_proizvoda: p.naziv_proizvoda,
                        dim: `${p.debljina}x${p.sirina}x${p.duzina} cm`,
                        m3: 0,
                        oznake: Array.isArray(p.oznake) ? p.oznake : [],
                    };
                }
                pkMap[p.paket_id].m3 += parseFloat(p.kolicina_final || 0) || 0;
            });
            setPaketiLager(Object.values(pkMap));
            setMasine(mRes.data || []);
            setProrezLog(prRes.data || []);
            if (mRes.data?.[0]?.naziv && !noviServis.masina) {
                setNoviServis((prev) => ({ ...prev, masina: mRes.data[0].naziv }));
            }
        } catch (e) {
            console.error('Greška pri učitavanju sušara/servisa:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { ucitajSve(); }, []);

    const sacuvajSarze = async (novaLista) => {
        setSarze(novaLista);
        const { error } = await supabase
            .from('ui_postavke')
            .upsert([{ modul_ime: SUSARE_KEY, postavke_jsonb: { lista: novaLista } }], { onConflict: 'modul_ime' });
        if (error) toast.error('Greška pri snimanju sušare: ' + error.message);
    };

    const dodajPaketUSarzu = (pk) => {
        if (!pk?.paket_id) return;
        setOdabraniPaketiSarze((prev) => {
            if (prev.some((x) => x.paket_id === pk.paket_id)) return prev;
            return [...prev, pk];
        });
        setPretragaPaketa('');
    };

    const ukloniPaketIzSarze = (paketId) => {
        setOdabraniPaketiSarze((prev) => prev.filter((x) => x.paket_id !== paketId));
    };

    const dodajSarzu = async () => {
        let listaPaketa = [...odabraniPaketiSarze];
        if (listaPaketa.length === 0 && pretragaPaketa.trim()) {
            const nadjen = paketiLager.find((p) => p.paket_id.toUpperCase() === pretragaPaketa.trim().toUpperCase());
            if (nadjen) listaPaketa = [nadjen];
            else listaPaketa = [{ paket_id: pretragaPaketa.trim().toUpperCase(), naziv_proizvoda: 'Ručni unos šarže', dim: '', m3: 0 }];
        }
        if (!novaSarza.komora.trim() || listaPaketa.length === 0) {
            return toast.warning('Unesite komoru sušare i odaberite barem jedan paket za sušenje!');
        }
        const ulVlaga = parseFloat(String(novaSarza.pocetna_vlaga).replace(',', '.'));
        const ciljVlaga = parseFloat(String(novaSarza.ciljna_vlaga).replace(',', '.'));
        if (!Number.isFinite(ulVlaga) || ulVlaga <= 0 || ulVlaga > 150 || !Number.isFinite(ciljVlaga) || ciljVlaga <= 0 || ciljVlaga > 100) {
            return toast.warning('Unesite ispravnu ulaznu i ciljnu vlagu (%)!');
        }

        const paketiIds = listaPaketa.map((p) => p.paket_id);
        const ukupnoM3 = parseFloat(listaPaketa.reduce((s, p) => s + (parseFloat(p.m3) || 0), 0).toFixed(3));
        const proizvodiOpis = [...new Set(listaPaketa.map((p) => p.naziv_proizvoda).filter(Boolean))].join(', ');

        const zapis = {
            id: `SUS-${Date.now().toString().slice(-6)}`,
            komora: novaSarza.komora.trim().toUpperCase(),
            paket_id: paketiIds.join(', '),
            paketi_ids: paketiIds,
            paketi_detalji: listaPaketa.map((p) => ({
                paket_id: p.paket_id,
                naziv_proizvoda: p.naziv_proizvoda,
                dim: p.dim,
                m3: parseFloat((parseFloat(p.m3) || 0).toFixed(3)),
            })),
            datum_ulaska: novaSarza.datum_ulaska,
            plan_zavrsetak: novaSarza.plan_zavrsetak,
            pocetna_vlaga: String(ulVlaga),
            ciljna_vlaga: String(ciljVlaga),
            napomena: novaSarza.napomena,
            proizvod: proizvodiOpis,
            m3: ukupnoM3,
            status: 'U SUŠENJU',
            snimio: user?.ime_prezime || 'Operater',
            created_at: new Date().toISOString(),
        };
        await sacuvajSarze([zapis, ...sarze]);
        await supabase.from('sistem_audit_log').insert([{
            korisnik: user?.ime_prezime || 'Operater',
            akcija: 'POKRENUTO_SUŠENJE_KOMORE',
            nivo_alarma: 'INFO',
            detalji: `${zapis.komora}: Ubačeno ${paketiIds.length} paketa (${formatBrojBHS(ukupnoM3, 3)} m³) • Ulazna vlaga ${ulVlaga}% → Cilj ${ciljVlaga}% • Plan završetka ${prikazDatumaBHS(zapis.plan_zavrsetak)}.`,
        }]);
        setOdabraniPaketiSarze([]);
        setPretragaPaketa('');
        setNovaSarza((prev) => ({ ...prev, napomena: '' }));
        toast.success(`Ubačeno u ${zapis.komora}: ${paketiIds.length} paketa (${formatBrojBHS(ukupnoM3, 3)} m³)!`);
    };

    const otvoriZavrsetakSarze = (sarza) => {
        setZavrsetakModal({
            sarza,
            zavrsna_vlaga: sarza.ciljna_vlaga || '10',
            datum_zavrsetka: toLocalIso(new Date()),
            oznaciKdNaLageru: true,
            napomena_izlaz: '',
        });
    };

    const potvrdiZavrsetakSarze = async () => {
        if (!zavrsetakModal?.sarza) return;
        const s = zavrsetakModal.sarza;
        const zVlaga = parseFloat(String(zavrsetakModal.zavrsna_vlaga || '').replace(',', '.'));
        if (!Number.isFinite(zVlaga) || zVlaga <= 0 || zVlaga > 100) {
            return toast.warning('Unesite izmjerenu završnu vlagu (%) pri završetku sušenja!');
        }

        const dUlaz = parseISODateLocal(s.datum_ulaska);
        const dKraj = parseISODateLocal(zavrsetakModal.datum_zavrsetka || toLocalIso(new Date()));
        const trajanjeDana = Math.max(1, Math.round((dKraj.getTime() - dUlaz.getTime()) / 86400000));
        const kdOznaka = `KD Sušeno (${String(zVlaga).replace('.', ',')}%)`;

        const nova = sarze.map((item) =>
            item.id === s.id
                ? {
                    ...item,
                    status: 'ZAVRŠENO',
                    datum_zavrsetka: zavrsetakModal.datum_zavrsetka,
                    zavrsna_vlaga: String(zVlaga),
                    trajanje_dana: trajanjeDana,
                    napomena_izlaz: zavrsetakModal.napomena_izlaz || '',
                    zavrsio: user?.ime_prezime || 'Operater',
                }
                : item
        );
        await sacuvajSarze(nova);

        // Automatski dodaj oznaku "KD Sušeno (X%)" na sve pakete ove šarže na lageru
        const pIds = Array.isArray(s.paketi_ids) && s.paketi_ids.length > 0
            ? s.paketi_ids
            : String(s.paket_id || '').split(',').map((x) => x.trim()).filter(Boolean);

        if (zavrsetakModal.oznaciKdNaLageru && pIds.length > 0) {
            const { data: redoviPaketa } = await supabase
                .from('paketi')
                .select('id, oznake')
                .in('paket_id', pIds);

            if (Array.isArray(redoviPaketa) && redoviPaketa.length > 0) {
                await Promise.all(
                    redoviPaketa.map((red) => {
                        const postojece = Array.isArray(red.oznake)
                            ? red.oznake.filter((o) => !String(o).toUpperCase().startsWith('KD SUŠENO'))
                            : [];
                        return supabase
                            .from('paketi')
                            .update({ oznake: [...postojece, kdOznaka] })
                            .eq('id', red.id);
                    })
                );
            }
        }

        await supabase.from('sistem_audit_log').insert([{
            korisnik: user?.ime_prezime || 'Operater',
            akcija: 'ZAVRŠENO_SUŠENJE_KOMORE',
            nivo_alarma: 'INFO',
            detalji: `${s.komora} završena nakon ${trajanjeDana} dana • Vlaga: ${s.pocetna_vlaga}% → ${zVlaga}% (Cilj: ${s.ciljna_vlaga}%) • Paketi: ${s.paket_id}.`,
        }]);

        setZavrsetakModal(null);
        toast.success(`Sušenje u ${s.komora} završeno (izlazna vlaga ${String(zVlaga).replace('.', ',')}%)${zavrsetakModal.oznaciKdNaLageru ? ' i paketi označeni kao KD Sušeno!' : '!'}`);
        ucitajSve();
    };

    const stampajIzvjestajSarze = (s) => {
        const stavke = Array.isArray(s.paketi_detalji) && s.paketi_detalji.length > 0
            ? s.paketi_detalji
            : [{ paket_id: s.paket_id, naziv_proizvoda: s.proizvod || 'Rezana građa', dim: '—', m3: s.m3 || 0 }];

        const redoviHtml = stavke.map((p, idx) => `
            <tr>
                <td>${idx + 1}.</td>
                <td><b>${escapeHtml(p.paket_id)}</b></td>
                <td>${escapeHtml(p.naziv_proizvoda || '—')}</td>
                <td style="text-align:center;">${escapeHtml(p.dim || '—')}</td>
                <td class="num">${Number(p.m3 || 0).toFixed(3)} m³</td>
            </tr>
        `).join('');

        const html = `
            <div class="info-grid">
                <div class="info-col-left">
                    <h4>Zapisnik Ciklusa Sušenja Drveta</h4>
                    <h2>${escapeHtml(s.komora)} — Šarža ${escapeHtml(s.id)}</h2>
                    <p>Status: <b>${escapeHtml(s.status)}</b> • Evidentirao: <b>${escapeHtml(s.snimio || '—')}</b></p>
                    ${s.napomena ? `<p>Napomena pri ulazu: ${escapeHtml(s.napomena)}</p>` : ''}
                    ${s.napomena_izlaz ? `<p>Napomena pri izlazu: ${escapeHtml(s.napomena_izlaz)}</p>` : ''}
                </div>
                <div class="info-col-right">
                    <p>Datum ulaska: <b>${escapeHtml(prikazDatumaBHS(s.datum_ulaska))}</b></p>
                    <p>${s.datum_zavrsetka ? `Datum završetka: <b>${escapeHtml(prikazDatumaBHS(s.datum_zavrsetka))} (${s.trajanje_dana || 1} dana)</b>` : `Planirani završetak: <b>${escapeHtml(prikazDatumaBHS(s.plan_zavrsetak))}</b>`}</p>
                    <p>Ulazna vlaga: <b>${escapeHtml(s.pocetna_vlaga)}%</b> → Ciljna: <b>${escapeHtml(s.ciljna_vlaga)}%</b></p>
                    <p>Završna izmjerena vlaga: <b>${s.zavrsna_vlaga ? `${escapeHtml(s.zavrsna_vlaga)}% (KD)` : 'U toku sušenja'}</b></p>
                </div>
            </div>
            <table>
                <thead>
                    <tr><th>#</th><th>Paket ID</th><th>Proizvod</th><th style="text-align:center;">Dimenzije</th><th class="num">Zapremina (m³)</th></tr>
                </thead>
                <tbody>${redoviHtml}</tbody>
            </table>
        `;
        const totali = `<div style="text-align:right;font-weight:900;font-size:13px;margin-top:8px;">UKUPNO U KOMORI: ${Number(s.m3 || 0).toFixed(3)} m³ (${stavke.length} paketa)</div>`;
        printDokument('ZAPISNIK SUŠARE', s.id, prikazDatumaBHS(s.datum_zavrsetka || s.datum_ulaska), html, '#ea580c', totali);
    };

    const obrisiSarzu = async (id) => {
        await sacuvajSarze(sarze.filter((s) => s.id !== id));
        toast.info('Zapis sušare uklonjen.');
    };

    // SERVIS MAŠINA & OŠTRENJE PILA
    const sacuvajServise = async (novaLista) => {
        setServisZapisi(novaLista);
        const { error } = await supabase
            .from('ui_postavke')
            .upsert([{ modul_ime: SERVIS_KEY, postavke_jsonb: { lista: novaLista } }], { onConflict: 'modul_ime' });
        if (error) toast.error('Greška pri snimanju servisa: ' + error.message);
    };

    const evidentirajServis = async () => {
        if (!noviServis.masina) return toast.warning('Odaberite mašinu!');
        const zapis = {
            id: `SRV-${Date.now().toString().slice(-6)}`,
            masina: noviServis.masina,
            tip: noviServis.tip,
            datum: toLocalIso(new Date()),
            interval_m3: Math.max(0, parseFloat(noviServis.interval_m3) || 50),
            interval_dana: Math.max(0, parseInt(noviServis.interval_dana, 10) || 14),
            napomena: noviServis.napomena,
            izvrsio: user?.ime_prezime || 'Operater',
            created_at: new Date().toISOString(),
        };
        await sacuvajServise([zapis, ...servisZapisi]);
        setNoviServis((p) => ({ ...p, napomena: '' }));
        toast.success(`Evidentiran servis (${zapis.tip}) za mašinu ${zapis.masina}!`);
    };

    const statusMasina = useMemo(() => {
        const danasIso = toLocalIso(new Date());
        const danasMs = new Date(`${danasIso}T12:00:00`).getTime();

        return masine.map((m) => {
            const zadnji = servisZapisi.find((s) => String(s.masina || '').toUpperCase() === String(m.naziv || '').toUpperCase());
            const odDatuma = zadnji?.datum || '2025-01-01';
            const mUp = String(m.naziv || '').toUpperCase();
            const mAlt = mUp.includes('PILANA') ? mUp.replace('PILANA', 'BRENTA') : mUp;

            const prorezOdServisa = prorezLog
                .filter((l) => {
                    const lm = String(l.masina || '').toUpperCase();
                    const d = String(l.datum || l.created_at || '').slice(0, 10);
                    return (lm === mUp || lm === mAlt) && d >= odDatuma;
                })
                .reduce((s, l) => s + (parseFloat(l.zapremina || 0) || 0), 0);

            const danaOdServisa = zadnji?.datum
                ? Math.max(0, Math.round((danasMs - new Date(`${zadnji.datum}T12:00:00`).getTime()) / 86400000))
                : null;

            const pragM3 = parseFloat(zadnji?.interval_m3 || 50) || 50;
            const pragDana = parseInt(zadnji?.interval_dana || 14, 10) || 14;
            const alarmM3 = prorezOdServisa >= pragM3;
            const alarmDani = danaOdServisa !== null && danaOdServisa >= pragDana;
            const upozorenje = !alarmM3 && !alarmDani && (prorezOdServisa >= pragM3 * 0.8 || (danaOdServisa !== null && danaOdServisa >= pragDana * 0.8));

            return {
                naziv: m.naziv,
                zadnji,
                prorezOdServisa: parseFloat(prorezOdServisa.toFixed(2)),
                danaOdServisa,
                pragM3,
                pragDana,
                stanje: alarmM3 || alarmDani ? 'ALARM' : upozorenje ? 'USKORO' : 'OK',
            };
        });
    }, [masine, servisZapisi, prorezLog]);

    const danasIso = toLocalIso(new Date());
    const ukupnoOdabranoM3 = useMemo(
        () => odabraniPaketiSarze.reduce((s, p) => s + (parseFloat(p.m3) || 0), 0),
        [odabraniPaketiSarze]
    );

    return (
        <div data-testid="susare-servis-panel" className="space-y-6 animate-in fade-in">
            {/* MODAL ZA ZAVRŠETAK SUŠENJA (SAMO ZAVRŠNA VLAGA PRI VAĐENJU — BEZ DNEVNIH SONDI) */}
            {zavrsetakModal && (
                <div className="erp-modal-backdrop fixed inset-0 z-[10050] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-theme-card border-2 border-emerald-500/60 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-theme-border pb-3">
                            <div>
                                <span className="text-[10px] font-black uppercase text-emerald-400 tracking-widest">Završetak Ciklusa Sušenja</span>
                                <h3 className="text-base font-black text-theme-text uppercase mt-0.5">
                                    🔥 {zavrsetakModal.sarza.komora} ({zavrsetakModal.sarza.id})
                                </h3>
                            </div>
                            <button type="button" onClick={() => setZavrsetakModal(null)} className="w-8 h-8 rounded-xl bg-theme-panel text-theme-muted hover:text-white font-black flex items-center justify-center">
                                <X size={16} />
                            </button>
                        </div>

                        <div className="p-3 rounded-xl bg-theme-panel border border-theme-border text-xs space-y-1">
                            <div className="text-theme-muted">Paketi u komori: <b className="text-theme-text font-mono">{zavrsetakModal.sarza.paket_id}</b></div>
                            <div className="text-theme-muted">Ulazna vlaga: <b className="text-sky-400">{zavrsetakModal.sarza.pocetna_vlaga}%</b> • Cilj bio: <b className="text-amber-400">{zavrsetakModal.sarza.ciljna_vlaga}%</b></div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-[10px] font-black uppercase text-emerald-400 block mb-1">Završna vlaga (%) *</label>
                                <input
                                    type="number"
                                    step="0.1"
                                    autoFocus
                                    value={zavrsetakModal.zavrsna_vlaga}
                                    onChange={(e) => setZavrsetakModal((p) => ({ ...p, zavrsna_vlaga: e.target.value }))}
                                    className="w-full p-3 rounded-xl bg-theme-panel border-2 border-emerald-500/50 text-base font-black text-center text-emerald-400 outline-none"
                                />
                            </div>
                            <div>
                                <label className="text-[10px] font-black uppercase text-theme-muted block mb-1">Datum završetka</label>
                                <DatumInput
                                    value={zavrsetakModal.datum_zavrsetka}
                                    onChange={(e) => setZavrsetakModal((p) => ({ ...p, datum_zavrsetka: e.target.value }))}
                                    className="w-full"
                                />
                            </div>
                        </div>

                        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-950/25 border border-emerald-500/30 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={zavrsetakModal.oznaciKdNaLageru}
                                onChange={(e) => setZavrsetakModal((p) => ({ ...p, oznaciKdNaLageru: e.target.checked }))}
                                className="mt-0.5 accent-emerald-500 w-4 h-4"
                            />
                            <span className="text-[11px] font-bold text-emerald-200 leading-snug">
                                Automatski dodaj oznaku <b>KD Sušeno ({zavrsetakModal.zavrsna_vlaga || '—'}%)</b> svim paketima iz ove komore na lageru
                            </span>
                        </label>

                        <input
                            type="text"
                            value={zavrsetakModal.napomena_izlaz}
                            onChange={(e) => setZavrsetakModal((p) => ({ ...p, napomena_izlaz: e.target.value }))}
                            placeholder="Završna napomena (opciono, npr. kvalitet sušenja odličan)..."
                            className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs text-theme-text outline-none"
                        />

                        <div className="flex gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setZavrsetakModal(null)}
                                className="px-4 py-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black uppercase text-theme-muted hover:text-theme-text"
                            >
                                Odustani
                            </button>
                            <button
                                type="button"
                                onClick={potvrdiZavrsetakSarze}
                                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase shadow-lg flex items-center justify-center gap-1.5"
                            >
                                <CheckCircle2 size={15} /> Potvrdi Završetak & KD Status
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className="flex flex-wrap gap-2 bg-theme-panel p-1.5 rounded-2xl border border-theme-border max-w-xl mx-auto">
                <button
                    type="button"
                    onClick={() => setSubTab('susare')}
                    className={`flex-1 py-3 px-4 rounded-xl text-[11px] font-black uppercase flex items-center justify-center gap-2 transition-all ${subTab === 'susare' ? 'bg-orange-600 text-white shadow-lg' : 'text-theme-muted hover:text-theme-text'}`}
                >
                    <Flame size={15} /> Sušare ({sarze.filter((s) => s.status === 'U SUŠENJU').length} aktivnih)
                </button>
                <button
                    type="button"
                    onClick={() => setSubTab('servis')}
                    className={`flex-1 py-3 px-4 rounded-xl text-[11px] font-black uppercase flex items-center justify-center gap-2 transition-all ${subTab === 'servis' ? 'bg-blue-600 text-white shadow-lg' : 'text-theme-muted hover:text-theme-text'}`}
                >
                    <Wrench size={15} /> Održavanje Mašina & Pila ({statusMasina.filter((m) => m.stanje === 'ALARM').length} alarma)
                </button>
            </div>

            {subTab === 'susare' ? (
                <div className="space-y-5">
                    <div className="bg-theme-card p-6 rounded-2xl border border-orange-500/40 shadow-xl space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <h3 className="text-orange-400 font-black uppercase text-xs tracking-widest flex items-center gap-2">
                                <Flame size={16} /> 1. Ulaz u Sušaru (Samo upis pri ubacivanju i završetku — bez dnevnih sondi)
                            </h3>
                            {odabraniPaketiSarze.length > 0 && (
                                <span className="text-[11px] font-black text-emerald-400 bg-emerald-950/40 px-3 py-1 rounded-full border border-emerald-500/40">
                                    Odabrano: {odabraniPaketiSarze.length} paketa ({formatBrojBHS(ukupnoOdabranoM3, 3)} m³)
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Komora Sušare</label>
                                <input value={novaSarza.komora} onChange={(e) => setNovaSarza((p) => ({ ...p, komora: e.target.value.toUpperCase() }))} placeholder="SUŠARA 1" className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text" />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Dodaj pakete sa lagera u komoru (možete dodati 1 ili više paketa)</label>
                                <MasterSearch
                                    data={paketiLager.filter((pk) => !odabraniPaketiSarze.some((o) => o.paket_id === pk.paket_id))}
                                    poljaZaPretragu={['paket_id', 'naziv_proizvoda', 'dim']}
                                    value={pretragaPaketa}
                                    clearOnSelect={true}
                                    onChange={(v) => setPretragaPaketa(v)}
                                    onSelect={dodajPaketUSarzu}
                                    placeholder="+ Pretraži paket po ID-u ili nazivu za ubacivanje u šaržu..."
                                    renderItem={(pk) => (
                                        <div className="flex justify-between text-xs">
                                            <span className="font-black">{pk.paket_id} — {pk.naziv_proizvoda} ({pk.dim})</span>
                                            <span className="font-black text-emerald-400">{formatBrojBHS(pk.m3, 3)} m³</span>
                                        </div>
                                    )}
                                />
                                {odabraniPaketiSarze.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                        {odabraniPaketiSarze.map((pk) => (
                                            <span key={pk.paket_id} className="px-2.5 py-1 rounded-lg bg-orange-500/15 border border-orange-500/40 text-orange-300 text-[10px] font-black font-mono flex items-center gap-1.5">
                                                📦 {pk.paket_id} ({formatBrojBHS(pk.m3, 3)} m³)
                                                <button type="button" onClick={() => ukloniPaketIzSarze(pk.paket_id)} className="text-red-400 hover:text-white">✕</button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Datum ubacivanja</label>
                                <DatumInput value={novaSarza.datum_ulaska} onChange={(e) => setNovaSarza((p) => ({ ...p, datum_ulaska: e.target.value }))} className="w-full" />
                            </div>
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Očekivani završetak</label>
                                <DatumInput value={novaSarza.plan_zavrsetak} onChange={(e) => setNovaSarza((p) => ({ ...p, plan_zavrsetak: e.target.value }))} className="w-full" />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Ulazna vlaga %</label>
                                    <input type="number" step="0.1" value={novaSarza.pocetna_vlaga} onChange={(e) => setNovaSarza((p) => ({ ...p, pocetna_vlaga: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-center text-theme-text" />
                                </div>
                                <div>
                                    <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Ciljna vlaga %</label>
                                    <input type="number" step="0.1" value={novaSarza.ciljna_vlaga} onChange={(e) => setNovaSarza((p) => ({ ...p, ciljna_vlaga: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-center text-emerald-400" />
                                </div>
                            </div>
                        </div>

                        <input
                            type="text"
                            value={novaSarza.napomena}
                            onChange={(e) => setNovaSarza((p) => ({ ...p, napomena: e.target.value }))}
                            placeholder="Napomena pri ulazu u sušaru (opciono — npr. bukva 50mm, režim laganog zagrijavanja)..."
                            className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs text-theme-text outline-none"
                        />

                        <button type="button" onClick={dodajSarzu} className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 shadow-lg">
                            <Plus size={15} /> Ubaci u Sušaru & Pokreni Ciklus
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {sarze.length === 0 ? (
                            <div className="col-span-full p-10 text-center bg-theme-card rounded-2xl border border-dashed border-theme-border text-xs text-theme-muted italic">
                                Trenutno nema evidentiranih šarži u sušarama.
                            </div>
                        ) : sarze.map((s) => {
                            const spremno = s.status === 'U SUŠENJU' && s.plan_zavrsetak && s.plan_zavrsetak <= danasIso;
                            return (
                                <div key={s.id} className={`p-5 rounded-2xl border-2 bg-theme-card space-y-2.5 shadow-lg ${s.status === 'ZAVRŠENO' ? 'border-emerald-500/35' : spremno ? 'border-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.2)]' : 'border-orange-500/40'}`}>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-black uppercase text-orange-400">🔥 {s.komora} <span className="text-[10px] text-theme-muted font-mono ml-1">({s.id})</span></span>
                                        <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-full ${s.status === 'ZAVRŠENO' ? 'bg-emerald-500/20 text-emerald-400' : spremno ? 'bg-amber-500 text-black animate-pulse' : 'bg-orange-500/20 text-orange-300'}`}>
                                            {s.status === 'ZAVRŠENO' ? `✅ KD ZAVRŠENO (${s.zavrsna_vlaga || s.ciljna_vlaga}%)` : spremno ? '🔔 SPREMNO ZA VAĐENJE' : s.status}
                                        </span>
                                    </div>
                                    <div className="text-sm font-black text-theme-text font-mono break-words">
                                        📦 {s.paket_id}
                                        {s.proizvod && <span className="block text-xs font-sans text-theme-muted font-bold mt-0.5">{s.proizvod}</span>}
                                    </div>
                                    <div className="flex flex-wrap gap-3 text-[11px] font-bold text-theme-muted">
                                        <span>📅 Ulaz: <b className="text-theme-text">{prikazDatumaBHS(s.datum_ulaska)}</b></span>
                                        {s.status === 'ZAVRŠENO' && s.datum_zavrsetka ? (
                                            <span>🏁 Završeno: <b className="text-emerald-400">{prikazDatumaBHS(s.datum_zavrsetka)}{s.trajanje_dana ? ` (${s.trajanje_dana}d)` : ''}</b></span>
                                        ) : (
                                            <span>🏁 Plan kraj: <b className="text-amber-400">{prikazDatumaBHS(s.plan_zavrsetak)}</b></span>
                                        )}
                                        <span>
                                            💧 Vlaga:{' '}
                                            <b className="text-sky-400">
                                                {s.pocetna_vlaga}% → {s.status === 'ZAVRŠENO' && s.zavrsna_vlaga ? `${s.zavrsna_vlaga}% (KD)` : `cilj ${s.ciljna_vlaga}%`}
                                            </b>
                                        </span>
                                        {s.m3 > 0 && <span>📐 <b className="text-emerald-400">{formatBrojBHS(s.m3, 3)} m³</b></span>}
                                    </div>
                                    {(s.napomena || s.napomena_izlaz) && (
                                        <div className="text-[10px] text-theme-muted bg-theme-panel/70 px-3 py-1.5 rounded-xl border border-theme-border">
                                            {s.napomena && <div>📝 Ulaz: {s.napomena}</div>}
                                            {s.napomena_izlaz && <div>✅ Izlaz: {s.napomena_izlaz}</div>}
                                        </div>
                                    )}
                                    <div className="flex gap-2 pt-2 border-t border-theme-border">
                                        {s.status === 'U SUŠENJU' && (
                                            <button type="button" onClick={() => otvoriZavrsetakSarze(s)} className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase flex items-center justify-center gap-1 shadow-md">
                                                <CheckCircle2 size={13} /> 2. Završi Sušenje (Upiši vlagu)
                                            </button>
                                        )}
                                        <button type="button" onClick={() => stampajIzvjestajSarze(s)} title="Štampaj A4 zapisnik šarže na 1 strani" className="px-3 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-[10px] font-black uppercase flex items-center gap-1">
                                            <Printer size={13} /> PDF
                                        </button>
                                        <button type="button" onClick={() => obrisiSarzu(s.id)} className="px-3 py-2 rounded-xl bg-red-900/30 hover:bg-red-600 text-red-400 hover:text-white text-[10px] font-black uppercase">
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ) : (
                <div className="space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {statusMasina.map((m) => (
                            <div key={m.naziv} className={`p-4 rounded-2xl border-2 bg-theme-card space-y-2 ${m.stanje === 'ALARM' ? 'border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.2)]' : m.stanje === 'USKORO' ? 'border-amber-500/60' : 'border-theme-border'}`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-black uppercase text-theme-text">⚙️ {m.naziv}</span>
                                    <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${m.stanje === 'ALARM' ? 'bg-red-600 text-white' : m.stanje === 'USKORO' ? 'bg-amber-500 text-black' : 'bg-emerald-500/20 text-emerald-400'}`}>
                                        {m.stanje === 'ALARM' ? '🚨 VRIJEME ZA SERVIS' : m.stanje === 'USKORO' ? '⚠️ USKORO' : '✅ UREDNO'}
                                    </span>
                                </div>
                                <div className="text-[11px] text-theme-muted font-bold space-y-1">
                                    <div>Prorez od zadnjeg servisa: <b className="text-theme-text">{m.prorezOdServisa} / {m.pragM3} m³</b></div>
                                    <div>Zadnji servis: <b className="text-theme-text">{m.zadnji ? `${prikazDatumaBHS(m.zadnji.datum)} (${m.zadnji.tip})` : 'Nije evidentiran'}</b></div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="bg-theme-card p-6 rounded-2xl border border-blue-500/40 shadow-xl space-y-4">
                        <h3 className="text-blue-400 font-black uppercase text-xs tracking-widest flex items-center gap-2">
                            <Wrench size={16} /> Evidentiraj Oštrenje Pile / Servis Mašine
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Mašina</label>
                                <select value={noviServis.masina} onChange={(e) => setNoviServis((p) => ({ ...p, masina: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text">
                                    {masine.map((m) => <option key={m.id} value={m.naziv}>{m.naziv}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Vrsta Zahvata</label>
                                <select value={noviServis.tip} onChange={(e) => setNoviServis((p) => ({ ...p, tip: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text">
                                    <option value="OŠTRENJE / ZAMJENA PILE">Oštrenje / Zamjena lista pile</option>
                                    <option value="PODMAZIVANJE I PREGLED">Podmazivanje i pregled</option>
                                    <option value="VELIKI SERVIS / REMENI">Veliki servis / Remeni / Ležajevi</option>
                                    <option value="POPRAVKA KVARA">Popravka kvara</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Alarm nakon (m³ proreza)</label>
                                <input type="number" value={noviServis.interval_m3} onChange={(e) => setNoviServis((p) => ({ ...p, interval_m3: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-center text-theme-text" />
                            </div>
                            <div>
                                <label className="text-[9px] text-theme-muted uppercase font-black block mb-1">Alarm nakon (dana)</label>
                                <input type="number" value={noviServis.interval_dana} onChange={(e) => setNoviServis((p) => ({ ...p, interval_dana: e.target.value }))} className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-center text-theme-text" />
                            </div>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-3">
                            <input value={noviServis.napomena} onChange={(e) => setNoviServis((p) => ({ ...p, napomena: e.target.value }))} placeholder="Napomena (npr. zamijenjen list 120mm, stavljen novi ležaj)..." className="flex-1 p-3 rounded-xl bg-theme-panel border border-theme-border text-xs text-theme-text" />
                            <button type="button" onClick={evidentirajServis} className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase shadow-lg shrink-0">
                                ✅ Snimi Servis
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
