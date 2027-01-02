"use client";
import React, { useState, useEffect, useRef } from 'react';
import { formatBrojBHS, prikazDatumaBHS } from '../utils/dateHelpers';

export default function DigitalnaPotvrdaPortalPage() {
    const [loading, setLoading] = useState(true);
    const [greska, setGreska] = useState('');
    const [podaci, setPodaci] = useState(null);
    const [paramsInfo, setParamsInfo] = useState({ tip: '', id: '', t: '', k: '' });

    const [potvrdioIme, setPotvrdioIme] = useState('');
    const [napomena, setNapomena] = useState('');
    const [imaPotpisNaPlatnu, setImaPotpisNaPlatnu] = useState(false);
    const [podrzavaBiometriju, setPodrzavaBiometriju] = useState(false);
    const [saljem, setSaljem] = useState(false);
    const [porukaGreskeUnosa, setPorukaGreskeUnosa] = useState('');

    const canvasRef = useRef(null);
    const crtaRef = useRef(false);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const sp = new URLSearchParams(window.location.search);
        const tip = sp.get('tip') || 'otpremnica';
        const id = sp.get('id') || '';
        const t = sp.get('t') || '';
        const k = sp.get('k') || '';
        setParamsInfo({ tip, id, t, k });

        if (window.PublicKeyCredential && typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
            window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
                .then((avail) => setPodrzavaBiometriju(Boolean(avail)))
                .catch(() => setPodrzavaBiometriju(false));
        }

        if (!id || !t) {
            setGreska('Neispravan ili nepotpun link za pregled dokumenta.');
            setLoading(false);
            return;
        }

        fetch(`/api/potvrda?tip=${encodeURIComponent(tip)}&id=${encodeURIComponent(id)}&t=${encodeURIComponent(t)}`)
            .then((r) => r.json())
            .then((res) => {
                if (!res?.ok) {
                    setGreska(res?.error || 'Dokument nije dostupan.');
                } else {
                    setPodaci(res);
                }
            })
            .catch(() => setGreska('Greška pri povezivanju sa serverom. Provjerite internet vezu.'))
            .finally(() => setLoading(false));
    }, []);

    // Crtanje svojeručnog potpisa prstom / mišem na ekranu
    const getKoordinate = (e) => {
        const canvas = canvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const touch = e.touches?.[0] || e.changedTouches?.[0];
        const clientX = touch ? touch.clientX : e.clientX;
        const clientY = touch ? touch.clientY : e.clientY;
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY,
        };
    };

    const zapocniPotpis = (e) => {
        if (e.cancelable) e.preventDefault();
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        const { x, y } = getKoordinate(e);
        crtaRef.current = true;
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const crtajPotpis = (e) => {
        if (!crtaRef.current) return;
        if (e.cancelable) e.preventDefault();
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        const { x, y } = getKoordinate(e);
        ctx.lineTo(x, y);
        ctx.stroke();
        if (!imaPotpisNaPlatnu) setImaPotpisNaPlatnu(true);
    };

    const zavrsiPotpis = () => {
        crtaRef.current = false;
    };

    const obrisiPlatno = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        setImaPotpisNaPlatnu(false);
    };

    const posaljiPotvrduNaServer = async ({ webauthnCredentialId = null, webauthnAttachment = null, zahtijevajPotpisSlika = false } = {}) => {
        setPorukaGreskeUnosa('');
        if (potvrdioIme.trim().length < 3) {
            setPorukaGreskeUnosa('Molimo upišite vaše puno ime i prezime prije potvrde.');
            return;
        }
        if (zahtijevajPotpisSlika && !imaPotpisNaPlatnu) {
            setPorukaGreskeUnosa('Povucite potpis prstom u polju za potpis iznad (ili potvrdite otiskom prsta / šifrom telefona).');
            return;
        }

        setSaljem(true);
        try {
            const potpisDataUrl = imaPotpisNaPlatnu && canvasRef.current ? canvasRef.current.toDataURL('image/png') : null;
            const ekran = typeof window !== 'undefined' ? `${window.screen?.width || 0}x${window.screen?.height || 0}` : '';
            const vremenskaZona = Intl.DateTimeFormat().resolvedOptions().timeZone || '';

            const res = await fetch('/api/potvrda', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tip: paramsInfo.tip,
                    id: paramsInfo.id,
                    token: paramsInfo.t,
                    potvrdioIme: potvrdioIme.trim(),
                    napomena: napomena.trim(),
                    kontaktOznaka: paramsInfo.k,
                    webauthnCredentialId,
                    webauthnAuthenticatorAttachment: webauthnAttachment,
                    potpisDataUrl,
                    ekran,
                    vremenskaZona,
                    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
                }),
            }).then((r) => r.json());

            if (!res?.ok) {
                setPorukaGreskeUnosa(res?.error || 'Potvrda nije uspjela. Pokušajte ponovo.');
            } else {
                setPodaci((prev) => ({ ...prev, potvrda: res.potvrda }));
            }
        } catch (err) {
            setPorukaGreskeUnosa('Greška u mreži prilikom slanja potvrde.');
        } finally {
            setSaljem(false);
        }
    };

    const pokreniBiometrijskuPotvrduTelefona = async () => {
        setPorukaGreskeUnosa('');
        if (potvrdioIme.trim().length < 3) {
            setPorukaGreskeUnosa('Prvo upišite vaše ime i prezime u polje iznad, pa zatim potvrdite otiskom prsta / FaceID / šifrom telefona.');
            return;
        }

        if (!window.PublicKeyCredential || !navigator.credentials?.create) {
            setPorukaGreskeUnosa('Vaš pretraživač ne podržava biometrijsku potvrdu — potpišite prstom u polju iznad i kliknite "Potvrdi potpisom na ekranu".');
            return;
        }

        try {
            const challengeBytes = new TextEncoder().encode(
                `${podaci?.challenge || 'TTM'}-${paramsInfo.id}-${podaci?.sha256 || ''}`.slice(0, 64)
            );
            const userIdBytes = new TextEncoder().encode(potvrdioIme.trim().slice(0, 32));

            const cred = await navigator.credentials.create({
                publicKey: {
                    challenge: challengeBytes,
                    rp: { name: podaci?.firma?.naziv || 'TTM d.o.o. ERP' },
                    user: {
                        id: userIdBytes,
                        name: potvrdioIme.trim(),
                        displayName: potvrdioIme.trim(),
                    },
                    pubKeyCredParams: [
                        { type: 'public-key', alg: -7 },   // ES256
                        { type: 'public-key', alg: -257 }, // RS256
                    ],
                    authenticatorSelection: {
                        authenticatorAttachment: 'platform',
                        userVerification: 'required',
                    },
                    timeout: 60000,
                    attestation: 'none',
                },
            });

            if (!cred?.id) {
                setPorukaGreskeUnosa('Biometrijska provjera na telefonu je otkazana.');
                return;
            }

            await posaljiPotvrduNaServer({
                webauthnCredentialId: cred.id,
                webauthnAttachment: cred.authenticatorAttachment || 'platform',
                zahtijevajPotpisSlika: false,
            });
        } catch (err) {
            setPorukaGreskeUnosa(
                'Otključavanje biometrijom/šifrom telefona nije završeno (ili ovaj uređaj nema postavljen PIN/otisak). Možete se potpisati prstom u polju iznad i kliknuti "Potvrdi potpisom na ekranu".'
            );
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
                <div className="text-center space-y-3">
                    <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">Učitavam zaštićeni dokument...</p>
                </div>
            </div>
        );
    }

    if (greska || !podaci?.dokument) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-slate-900 border-2 border-red-500/50 rounded-3xl p-6 text-center space-y-3 shadow-2xl">
                    <div className="text-4xl">🔒</div>
                    <h1 className="text-base font-black uppercase text-red-400">Pristup Dokumentu Odbijen</h1>
                    <p className="text-xs text-slate-300">{greska}</p>
                </div>
            </div>
        );
    }

    const { tip, dokument: doc, firma, potvrda, sha256 } = podaci;
    const jePonuda = tip === 'ponuda';
    const stavke = Array.isArray(doc.stavke_jsonb) ? doc.stavke_jsonb : [];
    const ukupnoM3Otp = !jePonuda
        ? stavke.reduce((s, x) => s + (parseFloat(x?.kolicina_obracun ?? x?.kolicina ?? 0) || 0), 0)
        : 0;

    return (
        <div data-testid="digitalna-potvrda-portal" className="min-h-screen bg-slate-950 text-slate-100 py-6 px-3 sm:px-6 font-sans">
            <div className="max-w-2xl mx-auto space-y-5">
                {/* ZAGLAVLJE FIRME I DOKUMENTA */}
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block">
                                {firma?.naziv || 'TTM d.o.o.'} • Digitalni Portal Dokumenata
                            </span>
                            <h1 className="text-xl sm:text-2xl font-black uppercase text-white mt-1">
                                {jePonuda ? 'PONUDA' : 'OTPREMNICA'} {doc.id}
                            </h1>
                            <p className="text-xs text-slate-400 mt-1">
                                Kupac: <b className="text-white">{doc.kupac_naziv}</b> • Datum: <b className="text-slate-200">{prikazDatumaBHS(doc.datum)}</b>
                            </p>
                        </div>
                        <span className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase border ${
                            potvrda
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                                : 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        }`}>
                            {potvrda ? '✅ POTVRĐENO I PRIHVAĆENO' : '⏳ ČEKA POTVRDU PRIJEMA'}
                        </span>
                    </div>

                    {!jePonuda && (doc.vozac || doc.registracija) && (
                        <div className="mt-3 text-xs text-slate-300 bg-slate-950/60 px-3.5 py-2.5 rounded-xl border border-slate-800 flex flex-wrap gap-4">
                            {doc.vozac && <span>🚛 Vozač: <b>{doc.vozac}</b></span>}
                            {doc.registracija && <span>🔢 Registracija: <b>{doc.registracija}</b></span>}
                            {doc.broj_veze && <span>📋 Veza: <b>{doc.broj_veze}</b></span>}
                        </div>
                    )}

                    {/* STAVKE DOKUMENTA */}
                    <div className="mt-4 space-y-2">
                        <div className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                            Stavke dokumenta ({stavke.length})
                        </div>
                        <div className="divide-y divide-slate-800 border border-slate-800 rounded-2xl overflow-hidden bg-slate-950/50">
                            {stavke.map((s, idx) => {
                                const kol = s.kolicina_unos ?? s.kolicina_obracun ?? s.kolicina ?? 0;
                                const jm = s.jm_unos || s.jm_obracun || s.jm || 'm³';
                                return (
                                    <div key={s.id || idx} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                                        <div className="min-w-0">
                                            <div className="font-black text-white">
                                                {idx + 1}. {s.naziv || 'Proizvod'}
                                            </div>
                                            <div className="text-[11px] text-slate-400 mt-0.5">
                                                {s.paket_id ? `Paket: ${s.paket_id} ` : s.sifra ? `Šifra: ${s.sifra} ` : ''}
                                                {s.dimenzije ? `• ${s.dimenzije} cm` : ''}
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <div className="font-black text-emerald-400 font-mono">
                                                {kol} {jm}
                                            </div>
                                            {jePonuda && s.ukupno !== undefined && (
                                                <div className="text-[11px] font-bold text-slate-300">
                                                    {formatBrojBHS(parseFloat(s.ukupno || 0), 2)} {doc.valuta || 'KM'}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* UKUPNO */}
                    <div className="mt-4 p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-emerald-300">
                            {jePonuda ? 'UKUPAN IZNOS PONUDE:' : 'UKUPNA KOLIČINA OTPREMNICE:'}
                        </span>
                        <span className="text-lg sm:text-xl font-black text-white font-mono">
                            {jePonuda
                                ? `${formatBrojBHS(parseFloat(doc.ukupno_sa_pdv || doc.ukupno_bez_pdv || 0), 2)} ${doc.valuta || 'KM'}`
                                : `${formatBrojBHS(ukupnoM3Otp, 3)} m³`}
                        </span>
                    </div>

                    {doc.napomena && (
                        <p className="mt-3 text-xs text-slate-400 bg-slate-950/50 p-3 rounded-xl border border-slate-800">
                            <b className="text-slate-300">Napomena:</b> {doc.napomena}
                        </p>
                    )}
                </div>

                {/* POTVRDA / CERTIFIKAT */}
                {potvrda ? (
                    <div data-testid="potvrda-certifikat-card" className="bg-emerald-950/35 border-2 border-emerald-500/60 rounded-3xl p-6 shadow-2xl space-y-3">
                        <div className="flex items-center gap-3">
                            <span className="text-3xl">🛡️</span>
                            <div>
                                <h2 className="text-base font-black uppercase text-emerald-400">
                                    Dokument je zvanično potvrđen
                                </h2>
                                <p className="text-xs text-slate-300">
                                    Digitalni dokaz potvrde je trajno pohranjen u {firma?.naziv || 'TTM d.o.o.'} sistemu.
                                </p>
                            </div>
                        </div>

                        <div className="bg-slate-950/70 border border-emerald-500/30 rounded-2xl p-4 text-xs space-y-1.5 font-mono">
                            <div>Potvrdio/la: <b className="text-white font-sans">{potvrda.potvrdio_ime}</b></div>
                            <div>Vrijeme: <b className="text-emerald-300">{new Date(potvrda.vrijeme_potvrde).toLocaleString('bs-BA')}</b></div>
                            <div>
                                Metoda:{' '}
                                <b className="text-sky-300">
                                    {potvrda.nacin_potvrde === 'BIOMETRIJA_TELEFONA_WEBAUTHN'
                                        ? '🔐 Biometrija / Šifra telefona (WebAuthn FIDO2)'
                                        : potvrda.nacin_potvrde === 'INTERNA_POTVRDA_ERP'
                                            ? '✅ Interna potvrda u ERP sistemu'
                                            : '✍️ Svojeručni potpis na ekranu uređaja'}
                                </b>
                            </div>
                            {potvrda.webauthn_credential_id && (
                                <div className="truncate">Kriptografski ID: <span className="text-slate-400">{potvrda.webauthn_credential_id}</span></div>
                            )}
                            <div className="truncate">SHA-256 pečat: <span className="text-slate-400">{potvrda.sha256_dokumenta}</span></div>
                        </div>

                        {potvrda.potpis_slika && (
                            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 text-center">
                                <span className="text-[10px] uppercase font-black text-slate-400 block mb-1">Svojeručni potpis:</span>
                                <img src={potvrda.potpis_slika} alt="Potpis" className="max-h-24 mx-auto" />
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="bg-slate-900 border-2 border-emerald-500/40 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4">
                        <div>
                            <h2 className="text-sm sm:text-base font-black uppercase text-emerald-400">
                                ✍️ Digitalna Potvrda {jePonuda ? 'Prihvatanja Ponude' : 'Prijema Robe po Otpremnici'}
                            </h2>
                            <p className="text-xs text-slate-400 mt-1">
                                Upišite vaše ime i prezime te potvrdite otiskom prsta / FaceID-om / šifrom vašeg mobitela (ili potpisom prstom na ekranu).
                            </p>
                        </div>

                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-300 block mb-1">
                                Ime i prezime odgovorne osobe *
                            </label>
                            <input
                                type="text"
                                value={potvrdioIme}
                                onChange={(e) => setPotvrdioIme(e.target.value)}
                                placeholder="Upišite vaše ime i prezime..."
                                className="w-full p-3.5 rounded-2xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-sm font-bold text-white outline-none"
                            />
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className="text-[10px] font-black uppercase text-slate-400">
                                    Svojeručni potpis prstom po ekranu (opciono uz biometriju, obavezno bez biometrije)
                                </label>
                                {imaPotpisNaPlatnu && (
                                    <button type="button" onClick={obrisiPlatno} className="text-[10px] font-black uppercase text-red-400 hover:text-red-300">
                                        Obriši potpis ✕
                                    </button>
                                )}
                            </div>
                            <canvas
                                ref={canvasRef}
                                width={560}
                                height={150}
                                onMouseDown={zapocniPotpis}
                                onMouseMove={crtajPotpis}
                                onMouseUp={zavrsiPotpis}
                                onMouseLeave={zavrsiPotpis}
                                onTouchStart={zapocniPotpis}
                                onTouchMove={crtajPotpis}
                                onTouchEnd={zavrsiPotpis}
                                className="w-full h-32 bg-slate-950 border-2 border-dashed border-slate-700 rounded-2xl touch-none cursor-crosshair"
                            />
                        </div>

                        <input
                            type="text"
                            value={napomena}
                            onChange={(e) => setNapomena(e.target.value)}
                            placeholder="Napomena uz potvrdu (opciono)..."
                            className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white outline-none"
                        />

                        {porukaGreskeUnosa && (
                            <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/50 text-xs text-red-300 font-bold">
                                ⚠️ {porukaGreskeUnosa}
                            </div>
                        )}

                        <div className="space-y-2.5 pt-1">
                            <button
                                type="button"
                                disabled={saljem}
                                onClick={pokreniBiometrijskuPotvrduTelefona}
                                className="w-full py-4 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-xl transition-all"
                            >
                                {saljem
                                    ? '⏳ Evidentiram potvrdu...'
                                    : podrzavaBiometriju
                                        ? '🔐 Potvrdi Otiskom Prsta / FaceID / Šifrom Telefona'
                                        : '🔐 Potvrdi Identitet Šifrom / Biometrijom Telefona'}
                            </button>

                            <button
                                type="button"
                                disabled={saljem}
                                onClick={() => posaljiPotvrduNaServer({ zahtijevajPotpisSlika: true })}
                                className="w-full py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 font-black text-[11px] uppercase tracking-wider border border-slate-700 transition-all"
                            >
                                ✍️ Potvrdi Svojeručnim Potpisom na Ekranu
                            </button>
                        </div>

                        <p className="text-[10px] text-slate-500 text-center leading-relaxed">
                            Zaštita integriteta SHA-256: <span className="font-mono">{String(sha256 || '').slice(0, 20)}…</span> • Sistem evidentira vrijeme potvrde, kriptografski potpis uređaja i mrežnu adresu kao dokaz prihvatanja.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
