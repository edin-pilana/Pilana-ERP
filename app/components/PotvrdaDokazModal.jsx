"use client";
import React from 'react';
import { toast } from 'sonner';

export default function PotvrdaDokazModal({ potvrda, linkUrl, naslovDokumenta, onClose }) {
    if (!potvrda && !linkUrl) return null;

    const kopirajLink = () => {
        if (!linkUrl || typeof navigator === 'undefined') return;
        navigator.clipboard?.writeText(linkUrl);
        toast.success('🔗 Zaštićeni link za digitalnu potvrdu je kopiran!');
    };

    return (
        <div className="erp-modal-backdrop fixed inset-0 z-[10060] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in" onClick={onClose}>
            <div className="bg-theme-card border-2 border-emerald-500/60 rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-start justify-between gap-2 border-b border-theme-border pb-3">
                    <div>
                        <span className="text-[10px] font-black uppercase text-emerald-400 tracking-widest">
                            Digitalni Certifikat & Link Potvrde
                        </span>
                        <h3 className="text-base font-black text-theme-text uppercase mt-0.5">
                            {naslovDokumenta}
                        </h3>
                    </div>
                    <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl bg-theme-panel text-theme-muted hover:text-white font-black flex items-center justify-center">
                        ✕
                    </button>
                </div>

                {potvrda ? (
                    <div className="space-y-3">
                        <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 text-xs space-y-1.5">
                            <div className="text-emerald-300 font-black uppercase text-[11px] mb-1">
                                ✅ Zvanično potvrđen i prihvaćen dokument
                            </div>
                            <div>👤 <b>Potvrdio/la:</b> <span className="text-theme-text font-black">{potvrda.potvrdio_ime}</span></div>
                            <div>🕒 <b>Datum i sekunda:</b> <span className="font-mono text-emerald-300">{new Date(potvrda.vrijeme_potvrde).toLocaleString('bs-BA')}</span></div>
                            <div>
                                🔐 <b>Način potvrde:</b>{' '}
                                <span className="text-sky-300 font-bold">
                                    {potvrda.nacin_potvrde === 'BIOMETRIJA_TELEFONA_WEBAUTHN'
                                        ? 'Biometrija / Šifra mobitela (WebAuthn FIDO2)'
                                        : potvrda.nacin_potvrde === 'INTERNA_POTVRDA_ERP'
                                            ? 'Interna potvrda direktno u ERP-u'
                                            : 'Svojeručni potpis prstom na mobitelu'}
                                </span>
                            </div>
                            {potvrda.kontakt_oznaka && <div>📲 <b>Poslano na kontakt:</b> {potvrda.kontakt_oznaka}</div>}
                            {potvrda.ip_adresa && potvrda.nacin_potvrde !== 'INTERNA_POTVRDA_ERP' && (
                                <div>🌐 <b>IP adresa:</b> <span className="font-mono">{potvrda.ip_adresa}</span></div>
                            )}
                            {potvrda.uredjaj_os_browser && potvrda.nacin_potvrde !== 'INTERNA_POTVRDA_ERP' && (
                                <div className="break-words text-[10px] text-theme-muted">
                                    📱 <b>Uređaj / Browser:</b> {potvrda.uredjaj_os_browser} {potvrda.ekran ? `(${potvrda.ekran})` : ''}
                                </div>
                            )}
                            {potvrda.webauthn_credential_id && (
                                <div className="break-all text-[10px] font-mono text-slate-400">
                                    🔑 WebAuthn ID: {potvrda.webauthn_credential_id}
                                </div>
                            )}
                            <div className="break-all text-[10px] font-mono text-slate-400">
                                🛡️ SHA-256 pečat: {potvrda.sha256_dokumenta}
                            </div>
                            {potvrda.napomena_kupca && (
                                <div className="pt-1 text-amber-300">📝 <b>Napomena:</b> {potvrda.napomena_kupca}</div>
                            )}
                        </div>

                        {potvrda.potpis_slika && (
                            <div className="p-3 rounded-2xl bg-slate-950 border border-theme-border text-center">
                                <span className="text-[9px] font-black uppercase text-theme-muted block mb-1">Svojeručni potpis sa ekrana:</span>
                                <img src={potvrda.potpis_slika} alt="Potpis kupca" className="max-h-24 mx-auto" />
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="p-4 rounded-2xl bg-amber-950/25 border border-amber-500/40 text-xs text-amber-200">
                        ⏳ Dokument još čeka potvrdu kupca (kupac može skenirati QR kod sa isprintanog PDF-a ili otvoriti link koji mu pošaljete na WhatsApp / E-mail, a možete ga potvrditi i vi interno jednim klikom u ERP-u).
                    </div>
                )}

                {linkUrl && (
                    <div className="space-y-2 pt-1">
                        <label className="text-[9px] font-black uppercase text-theme-muted block">
                            Link digitalnog portala za kupca (isti link se nalazi i u QR kodu na PDF-u):
                        </label>
                        <div className="flex gap-2">
                            <input
                                type="text"
                                readOnly
                                value={linkUrl}
                                className="flex-1 p-2.5 rounded-xl bg-theme-panel border border-theme-border text-[11px] font-mono text-sky-300 outline-none"
                            />
                            <button
                                type="button"
                                onClick={kopirajLink}
                                className="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-black uppercase shrink-0"
                            >
                                📋 Kopiraj
                            </button>
                            <a
                                href={linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase shrink-0 flex items-center"
                            >
                                ↗ Otvori
                            </a>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
