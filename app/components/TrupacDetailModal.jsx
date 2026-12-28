"use client";
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Truck, Scissors, Package, History, Scale, Coins, FileText, ArrowRight, ArrowLeft } from 'lucide-react';
import { supabase } from '../utils/supabaseClient';
import { prikazDatumaBHS, formatBrojBHS } from '../utils/dateHelpers';
import { ocistiTekstDetalja } from '../utils/notificationHelpers';

export default function TrupacDetailModal({ trupac, onClose, onSelectTrupac = null }) {
    const [mounted, setMounted] = useState(false);
    const [loading, setLoading] = useState(true);
    const [prorezLog, setProrezLog] = useState(null);
    const [majka, setMajka] = useState(null);
    const [djeca, setDjeca] = useState([]);
    const [paketi, setPaketi] = useState([]);
    const [audit, setAudit] = useState([]);

    useEffect(() => { setMounted(true); }, []);

    useEffect(() => {
        if (!trupac?.id) return;
        let cancelled = false;

        const ucitajSve = async () => {
            setLoading(true);
            const tid = String(trupac.id).trim();
            try {
                const [prRes, majkaRes, djecaRes, pakRes, audRes] = await Promise.all([
                    supabase.from('prorez_log').select('*').eq('trupac_id', tid).order('created_at', { ascending: false }).limit(5),
                    trupac.parent_id ? supabase.from('trupci').select('*').eq('id', trupac.parent_id).maybeSingle() : Promise.resolve({ data: null }),
                    supabase.from('trupci').select('*').eq('parent_id', tid).order('id', { ascending: true }),
                    supabase.from('paketi').select('id, paket_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_ulaz, jm, kolicina_final, masina, status, otpremnica_id, broj_veze, ulaz_trupci_ids').filter('ulaz_trupci_ids', 'cs', `{"${tid.replace(/["\\{}]/g, '')}"}`).limit(30),
                    supabase.from('sistem_audit_log').select('*').ilike('detalji', `%${tid}%`).order('vrijeme', { ascending: false }).limit(25),
                ]);

                if (cancelled) return;
                setProrezLog((prRes.data || [])[0] || null);
                setMajka(majkaRes.data || null);
                setDjeca(djecaRes.data || []);

                let pakLista = pakRes.data || [];
                // Fallback ako baza vrati grešku za JSON/array contains operator
                if (pakRes.error) {
                    const { data: sviPk } = await supabase.from('paketi').select('id, paket_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_ulaz, jm, kolicina_final, masina, status, otpremnica_id, broj_veze, ulaz_trupci_ids').order('created_at', { ascending: false }).limit(400);
                    pakLista = (sviPk || []).filter((p) => {
                        const raw = p.ulaz_trupci_ids;
                        if (!raw) return false;
                        if (Array.isArray(raw)) return raw.includes(tid);
                        return String(raw).includes(tid);
                    });
                }
                setPaketi(pakLista);

                const escaped = tid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const re = new RegExp(`(^|[^0-9A-Za-z_-])${escaped}([^0-9A-Za-z_-]|$)`, 'i');
                setAudit((audRes.data || []).filter((a) => re.test(`${a.detalji || ''} ${a.akcija || ''}`)));
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        ucitajSve();
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => {
            cancelled = true;
            window.removeEventListener('keydown', onKey);
        };
    }, [trupac?.id]);

    if (!mounted || !trupac) return null;

    const jeOtvoren = trupac.zakljucen_prijem === false;
    const statusNorm = String(trupac.status || 'na_lageru').toLowerCase();
    const imaKontrolu = trupac.kontrolna_zapremina !== null && trupac.kontrolna_zapremina !== undefined && parseFloat(trupac.kontrolna_zapremina) > 0;
    const zapPapir = parseFloat(trupac.zapremina || 0) || 0;
    const zapKontrola = imaKontrolu ? (parseFloat(trupac.kontrolna_zapremina) || 0) : null;
    const efektivnaZap = imaKontrolu ? zapKontrola : zapPapir;
    const razlikaM3 = imaKontrolu ? (zapKontrola - zapPapir) : 0;
    const razlikaPct = imaKontrolu && zapPapir > 0 ? ((razlikaM3 / zapPapir) * 100) : 0;
    const nabavnaKM = parseFloat(trupac.nabavna_vrijednost || 0) || 0;
    const cijenaPoM3 = efektivnaZap > 0 && nabavnaKM > 0 ? (nabavnaKM / efektivnaZap) : 0;
    const djecaUkupnoM3 = djeca.reduce((s, d) => s + (parseFloat(d.kontrolna_zapremina || d.zapremina || 0) || 0), 0);
    const kaloKrojenjaM3 = djeca.length > 0 ? Math.max(0, efektivnaZap - djecaUkupnoM3) : 0;

    const statusBadge = jeOtvoren
        ? { label: '⏳ U TOKU PRIJEMA (NIJE ZAKLJUČENO)', cls: 'bg-amber-500 text-black animate-pulse' }
        : statusNorm === 'prorezano'
            ? { label: '🪚 PROREZANO', cls: 'bg-red-600 text-white' }
            : statusNorm === 'prekrojeno'
                ? { label: '✂️ PREKROJENO', cls: 'bg-purple-600 text-white' }
                : { label: '✅ NA LAGERU', cls: 'bg-emerald-600 text-white' };

    const handleJump = (target) => {
        if (!target) return;
        if (typeof onSelectTrupac === 'function') onSelectTrupac(target);
    };

    return createPortal(
        <div
            data-testid="trupac-detail-modal"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            className="erp-modal-backdrop fixed inset-0 z-[5500] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-in fade-in"
        >
            <div className="bg-theme-card border-2 border-emerald-500/60 rounded-[2rem] shadow-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto custom-scrollbar p-5 sm:p-7 relative text-theme-text">
                <button
                    type="button"
                    aria-label="Zatvori detalje trupca"
                    onClick={onClose}
                    className="absolute top-5 right-5 p-2 rounded-xl bg-theme-panel border border-theme-border text-theme-muted hover:text-red-400 hover:border-red-500 transition-colors"
                >
                    <X size={20} />
                </button>

                {/* HEADER */}
                <div className="pr-12 border-b border-theme-border pb-4 mb-5">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-full ${statusBadge.cls}`}>
                            {statusBadge.label}
                        </span>
                        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-theme-panel border border-theme-border text-theme-accent">
                            {trupac.vrsta || '—'} • Klasa: {trupac.klasa || '—'}
                        </span>
                        {trupac.broj_plocice && (
                            <span className="text-[10px] font-mono font-black px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-400">
                                Pločica: {trupac.broj_plocice}
                            </span>
                        )}
                        {trupac.redni_broj && (
                            <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-theme-panel border border-theme-border text-theme-muted">
                                Red. br: {trupac.redni_broj}
                            </span>
                        )}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black font-mono text-amber-400">QR / ID: {trupac.id}</h2>
                    {trupac.broj_trupca && (
                        <p className="text-xs font-bold text-theme-muted mt-0.5">Interni broj trupca: <span className="text-theme-text font-mono">{trupac.broj_trupca}</span></p>
                    )}
                </div>

                {/* 1. DIMENZIJE & ZAPREMINA (PAPIRNO VS KONTROLNO) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-5">
                    <div className="bg-theme-panel border border-theme-border rounded-2xl p-4">
                        <h4 className="text-[10px] font-black uppercase tracking-wider text-theme-muted flex items-center gap-1.5 mb-2.5">
                            <Scale size={13} className="text-blue-400" /> Papirne mjere (Otpremnica)
                        </h4>
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="bg-theme-card rounded-xl p-2.5 border border-theme-border">
                                <span className="text-[9px] font-bold uppercase text-theme-muted block">Dužina</span>
                                <span className="text-sm font-black font-mono">{formatBrojBHS(parseFloat(trupac.duzina || 0), 2)} m</span>
                            </div>
                            <div className="bg-theme-card rounded-xl p-2.5 border border-theme-border">
                                <span className="text-[9px] font-bold uppercase text-theme-muted block">Prečnik</span>
                                <span className="text-sm font-black font-mono">Ø {formatBrojBHS(parseFloat(trupac.promjer || 0), 1)} cm</span>
                            </div>
                            <div className="bg-theme-card rounded-xl p-2.5 border border-blue-500/30">
                                <span className="text-[9px] font-bold uppercase text-blue-400 block">Zapremina</span>
                                <span className="text-sm font-black font-mono text-blue-400">{formatBrojBHS(zapPapir, 3)} m³</span>
                            </div>
                        </div>
                    </div>

                    <div className={`rounded-2xl p-4 border ${imaKontrolu ? 'bg-amber-950/20 border-amber-500/40' : 'bg-theme-panel border-theme-border opacity-80'}`}>
                        <h4 className="text-[10px] font-black uppercase tracking-wider text-amber-400 flex items-center justify-between mb-2.5">
                            <span>🔍 Kontrolno mjerenje (Stovarište)</span>
                            {imaKontrolu && (
                                <span className={`font-mono px-2 py-0.5 rounded-full text-[9px] ${razlikaM3 < 0 ? 'bg-red-500/20 text-red-400' : razlikaM3 > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700 text-slate-300'}`}>
                                    {razlikaM3 >= 0 ? '+' : ''}{formatBrojBHS(razlikaM3, 3)} m³ ({razlikaPct >= 0 ? '+' : ''}{formatBrojBHS(razlikaPct, 1)}%)
                                </span>
                            )}
                        </h4>
                        {imaKontrolu ? (
                            <div className="grid grid-cols-3 gap-2 text-center">
                                <div className="bg-theme-card rounded-xl p-2.5 border border-amber-500/30">
                                    <span className="text-[9px] font-bold uppercase text-theme-muted block">Stv. dužina</span>
                                    <span className="text-sm font-black font-mono">{formatBrojBHS(parseFloat(trupac.kontrolna_duzina || 0), 2)} m</span>
                                </div>
                                <div className="bg-theme-card rounded-xl p-2.5 border border-amber-500/30">
                                    <span className="text-[9px] font-bold uppercase text-theme-muted block">Stv. prečnik</span>
                                    <span className="text-sm font-black font-mono">Ø {formatBrojBHS(parseFloat(trupac.kontrolni_promjer || 0), 1)} cm</span>
                                </div>
                                <div className="bg-theme-card rounded-xl p-2.5 border border-emerald-500/40">
                                    <span className="text-[9px] font-bold uppercase text-emerald-400 block">Efektivno</span>
                                    <span className="text-sm font-black font-mono text-emerald-400">{formatBrojBHS(zapKontrola, 3)} m³</span>
                                </div>
                            </div>
                        ) : (
                            <p className="text-xs text-theme-muted italic py-3">Nije rađeno kontrolno premjeravanje — važe mjere sa otpremnice ({formatBrojBHS(zapPapir, 3)} m³).</p>
                        )}
                    </div>
                </div>

                {/* 2. DOKUMENT, PORIJEKLO & NABAVNA VRIJEDNOST */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-5">
                    <div className="md:col-span-2 bg-theme-panel border border-theme-border rounded-2xl p-4 space-y-2">
                        <h4 className="text-[10px] font-black uppercase tracking-wider text-theme-muted flex items-center gap-1.5 pb-1.5 border-b border-theme-border">
                            <FileText size={13} className="text-emerald-400" /> Porijeklo & Dokumentacija
                        </h4>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                            <div><span className="text-theme-muted block text-[10px] uppercase">Šumarija</span><span className="font-black">{trupac.sumarija || '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Podružnica</span><span className="font-black">{trupac.podruznica || '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Otpremnica br.</span><span className="font-black font-mono text-amber-400">{trupac.otpremnica_broj || '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Datum otpremnice</span><span className="font-black">{trupac.otpremnica_datum ? prikazDatumaBHS(trupac.otpremnica_datum) : '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Prevoznik</span><span className="font-black">{trupac.prevoznik || '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Odjel</span><span className="font-black font-mono">{trupac.odjel || '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Datum prijema</span><span className="font-black">{trupac.datum_prijema ? prikazDatumaBHS(trupac.datum_prijema) : '—'}</span></div>
                            <div><span className="text-theme-muted block text-[10px] uppercase">Primio / Snimio</span><span className="font-black text-blue-400">{trupac.snimio_korisnik || '—'}</span></div>
                            {trupac.created_at && (
                                <div className="col-span-2">
                                    <span className="text-theme-muted block text-[10px] uppercase">Tačno vrijeme upisa u bazu</span>
                                    <span className="font-mono font-bold text-[11px]">{new Date(trupac.created_at).toLocaleString('de-DE')}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="bg-emerald-950/20 border border-emerald-500/40 rounded-2xl p-4 flex flex-col justify-between">
                        <div>
                            <h4 className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5 pb-1.5 border-b border-emerald-500/30 mb-3">
                                <Coins size={13} /> Nabavna Vrijednost
                            </h4>
                            <p className="text-2xl font-black font-mono text-emerald-400">
                                {nabavnaKM > 0 ? `${formatBrojBHS(nabavnaKM, 2)} KM` : 'Nije unešena'}
                            </p>
                            {cijenaPoM3 > 0 && (
                                <p className="text-xs font-bold text-theme-muted mt-1">
                                    Jedinično: <span className="text-theme-text font-mono">{formatBrojBHS(cijenaPoM3, 2)} KM/m³</span>
                                </p>
                            )}
                        </div>
                        <div className="pt-3 border-t border-emerald-500/20 text-[10px] font-bold text-theme-muted">
                            Efektivna zapremina za obračun: <span className="text-emerald-400 font-mono font-black">{formatBrojBHS(efektivnaZap, 3)} m³</span>
                        </div>
                    </div>
                </div>

                {/* 3. KROJENJE (MAJKA / DJECA) */}
                {(majka || djeca.length > 0) && (
                    <div className="bg-purple-950/20 border border-purple-500/40 rounded-2xl p-4 mb-5 space-y-3">
                        <h4 className="text-[10px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                            <Scissors size={13} /> Sljedivost Krojenja
                        </h4>
                        {majka && (
                            <div
                                onClick={() => handleJump(majka)}
                                className="p-3 rounded-xl bg-theme-panel border border-purple-500/30 flex items-center justify-between gap-2 cursor-pointer hover:border-purple-400 transition-colors"
                            >
                                <span className="text-xs font-bold flex items-center gap-2">
                                    <ArrowLeft size={14} className="text-purple-400" />
                                    Izvorni trupac (Majka): <span className="font-mono font-black text-amber-400">{majka.id}</span>
                                </span>
                                <span className="text-[11px] font-mono text-theme-muted">
                                    {majka.duzina}m × Ø{majka.promjer}cm ({formatBrojBHS(parseFloat(majka.zapremina || 0), 3)} m³)
                                </span>
                            </div>
                        )}
                        {djeca.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[10px] font-bold uppercase text-purple-300">
                                    Nastali komadi ({djeca.length}) • Kalo krojenja: <span className="font-mono text-amber-400">{formatBrojBHS(kaloKrojenjaM3, 3)} m³</span>
                                </p>
                                {djeca.map((d) => (
                                    <div
                                        key={d.id}
                                        onClick={() => handleJump(d)}
                                        className="p-2.5 rounded-xl bg-theme-panel border border-purple-500/30 flex items-center justify-between gap-2 cursor-pointer hover:border-purple-400 text-xs"
                                    >
                                        <span className="flex items-center gap-2 font-bold">
                                            <ArrowRight size={13} className="text-purple-400" />
                                            <span className="font-mono font-black text-amber-400">{d.id}</span>
                                            <span className="text-[10px] uppercase text-theme-muted">({d.status})</span>
                                        </span>
                                        <span className="font-mono font-black text-emerald-400">
                                            {d.duzina}m × Ø{d.promjer}cm • {formatBrojBHS(parseFloat(d.kontrolna_zapremina || d.zapremina || 0), 3)} m³
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* 4. PROREZ & POVEZANI PAKETI */}
                {loading ? (
                    <p className="text-xs font-bold text-theme-accent animate-pulse py-4 text-center">Učitavam sljedivost proreza, paketa i izmjena...</p>
                ) : (
                    <>
                        {prorezLog && (
                            <div className="bg-red-950/20 border border-red-500/40 rounded-2xl p-4 mb-5">
                                <h4 className="text-[10px] font-black uppercase tracking-wider text-red-400 flex items-center gap-1.5 mb-2">
                                    <Truck size={13} /> Podaci o Prorezu (Brenta)
                                </h4>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Datum</span><span className="font-black">{prorezLog.datum ? prikazDatumaBHS(prorezLog.datum) : '—'}</span></div>
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Mašina</span><span className="font-black">{prorezLog.masina || '—'}</span></div>
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Mjesto</span><span className="font-black">{prorezLog.mjesto || '—'}</span></div>
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Brentista</span><span className="font-black text-amber-300">{prorezLog.brentista || '—'}</span></div>
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Viljuškarista</span><span className="font-black">{prorezLog.viljuskarista || '—'}</span></div>
                                    <div><span className="text-[10px] text-theme-muted uppercase block">Zapremina</span><span className="font-black font-mono text-emerald-400">{formatBrojBHS(parseFloat(prorezLog.zapremina || 0), 3)} m³</span></div>
                                </div>
                            </div>
                        )}

                        {paketi.length > 0 && (
                            <div className="bg-blue-950/20 border border-blue-500/40 rounded-2xl p-4 mb-5 space-y-2">
                                <h4 className="text-[10px] font-black uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
                                    <Package size={13} /> Povezani Paketi nastali od ovog trupca ({paketi.length})
                                </h4>
                                <div className="space-y-1.5 max-h-44 overflow-y-auto custom-scrollbar">
                                    {paketi.map((pk) => (
                                        <div key={pk.id} className="p-2.5 rounded-xl bg-theme-panel border border-blue-500/30 flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0">
                                                <span className="font-mono font-black text-blue-400">{pk.paket_id}</span>
                                                <span className="ml-2 font-bold">{pk.naziv_proizvoda}</span>
                                                <span className="ml-2 text-[10px] text-theme-muted">({pk.debljina}×{pk.sirina}×{pk.duzina} cm • {pk.masina})</span>
                                            </div>
                                            <span className="font-mono font-black text-emerald-400 shrink-0">{formatBrojBHS(parseFloat(pk.kolicina_final || 0), 3)} m³</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* 5. AUDIT HISTORIJA */}
                        <div className="space-y-2">
                            <h4 className="text-[10px] font-black uppercase tracking-wider text-theme-muted flex items-center gap-1.5 border-b border-theme-border pb-1.5">
                                <History size={13} /> Hronologija / Audit log ({audit.length})
                            </h4>
                            {audit.length === 0 ? (
                                <p className="text-xs text-theme-muted italic py-2">Nema dodatnih naknadnih izmjena za ovaj trupac.</p>
                            ) : (
                                <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
                                    {audit.map((a) => (
                                        <div key={a.id} className="p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs">
                                            <div className="flex justify-between text-[10px] text-theme-muted font-bold">
                                                <span>{new Date(a.vrijeme || a.created_at).toLocaleString('de-DE')}</span>
                                                <span className="text-amber-400 uppercase">{a.korisnik}</span>
                                            </div>
                                            <p className="font-black text-blue-400 text-[10px] uppercase mt-0.5">{a.akcija}</p>
                                            <p className="text-[11px] text-theme-text mt-0.5">{ocistiTekstDetalja(a.detalji || '')}</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>,
        document.body
    );
}
