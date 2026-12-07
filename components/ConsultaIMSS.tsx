"use client";
import React, { useState } from 'react';
import { createClient } from '../utils/supabase/client';
import { 
  Search, 
  User, 
  Mail, 
  FileText, 
  Copy, 
  Check, 
  ShieldAlert,
  Loader2,
  Inbox,
  UserCheck,
  Phone,
  Hash,
  BadgeInfo,
  Users
} from 'lucide-react';

interface PadronRecord {
  id: string | number;
  nombre: string;
  apellido_paterno: string;
  apellido_materno: string;
  curp: string;
  rfc: string;
  nss?: string;
  telefono?: string;
  correo?: string;
  tipo_pension?: string;
  tipo_cliente?: string;
}

interface ConsultaIMSSProps {
  onStartActualizacion?: (nombre: string, correoAnterior: string) => void;
}

const GLOSARIO_PENSION: Record<string, string> = {
  CE: 'CESANTÍA',
  VI: 'VIUDEZ',
  VE: 'VEJEZ',
  IN: 'INVALIDEZ',
  VO: 'VIUDEZ - ORFANDAD',
  IP: 'INCAPACIDAD PERMANENTE',
  OR: 'ORFANDAD',
  AS: 'ASCENDIENTES',
};

const formatTipoPension = (val?: string) => {
  if (!val) return 'NO ESPECIFICADO';
  const upper = val.trim().toUpperCase();
  return GLOSARIO_PENSION[upper] || upper;
};

const enmascararTelefono = (tel?: string) => {
  if (!tel || tel === 'Sin telefono') return '';
  const digits = tel.replace(/\D/g, '');
  if (digits.length < 4) return '';
  return `••••••${digits.slice(-4)}`;
};

// Deduplica registros idénticos (misma CURP + NSS + Tipo de Pensión), conservando el más completo
const deduplicarRegistros = (lista: PadronRecord[]): PadronRecord[] => {
  const mapa = new Map<string, PadronRecord>();

  const puntaje = (r: PadronRecord) => {
    let p = 0;
    if (r.correo && r.correo.trim()) p += 4;
    if (r.telefono && r.telefono !== 'Sin telefono') p += 3;
    if (r.nss && r.nss.trim()) p += 2;
    if (r.tipo_pension && r.tipo_pension.trim()) p += 2;
    return p;
  };

  for (const r of lista) {
    const curpKey = (r.curp || '').trim().toUpperCase();
    const nombreKey = `${r.nombre || ''}|${r.apellido_paterno || ''}|${r.apellido_materno || ''}`.trim().toUpperCase();
    const nssKey = (r.nss || '').trim();
    const pensionKey = formatTipoPension(r.tipo_pension);
    const key = `${curpKey || nombreKey}|${nssKey}|${pensionKey}`;

    const existente = mapa.get(key);
    if (!existente) {
      mapa.set(key, r);
    } else {
      // Combinar campos faltantes y quedarse con el de mayor puntaje
      const mejor = puntaje(r) > puntaje(existente) ? { ...r } : { ...existente };
      const otro = puntaje(r) > puntaje(existente) ? existente : r;
      if (!mejor.correo && otro.correo) mejor.correo = otro.correo;
      if ((!mejor.telefono || mejor.telefono === 'Sin telefono') && otro.telefono && otro.telefono !== 'Sin telefono') {
        mejor.telefono = otro.telefono;
      }
      if (!mejor.nss && otro.nss) mejor.nss = otro.nss;
      if (!mejor.tipo_pension && otro.tipo_pension) mejor.tipo_pension = otro.tipo_pension;
      mapa.set(key, mejor);
    }
  }

  return Array.from(mapa.values());
};

export function ConsultaIMSS({ onStartActualizacion: _onStartActualizacion }: ConsultaIMSSProps) {
  const [modoBusqueda, setModoBusqueda] = useState<'clave' | 'nombre'>('clave');
  const [searchTerm, setSearchTerm] = useState("");
  const [apellidoPaterno, setApellidoPaterno] = useState("");
  const [apellidoMaterno, setApellidoMaterno] = useState("");
  const [nombreBusqueda, setNombreBusqueda] = useState("");

  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState<PadronRecord[]>([]);
  const [searched, setSearched] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const supabase = createClient();

  const handleCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setRecords([]);
    setSearched(false);

    if (modoBusqueda === 'clave') {
      const term = searchTerm.trim().toUpperCase().replace(/\s+/g, '');
      if (!term) return;

      const esTelefono = /^\d{10}$/.test(term);
      const esNss = /^\d{11}$/.test(term);
      const esRfc = !esTelefono && term.length === 10;
      const esCurp = term.length === 18;

      if (!esTelefono && !esNss && !esRfc && !esCurp) {
        setError("Ingresa un Teléfono (10 dígitos), RFC (10 caracteres), NSS (11 dígitos) o CURP (18 caracteres).");
        return;
      }

      setLoading(true);
      try {
        let query = supabase.from('padron_imss').select('*');
        if (esTelefono) {
          query = query.eq('telefono', term).limit(50);
        } else if (esNss) {
          query = query.eq('nss', term).limit(30);
        } else if (esRfc) {
          query = query.eq('rfc', term).limit(50);
        } else {
          query = query.eq('curp', term).limit(30);
        }

        const { data, error: dbError } = await query;
        if (dbError) throw dbError;

        setRecords(deduplicarRegistros((data as PadronRecord[]) || []));
        setSearched(true);
      } catch (err: any) {
        console.error(err);
        setError("Ocurrió un error al buscar en el padrón.");
      } finally {
        setLoading(false);
      }
    } else {
      const pat = apellidoPaterno.trim().toUpperCase();
      const mat = apellidoMaterno.trim().toUpperCase();
      const nom = nombreBusqueda.trim().toUpperCase();

      if (!pat) {
        setError("El Apellido Paterno es obligatorio para buscar por nombre.");
        return;
      }

      setLoading(true);
      try {
        let query = supabase
          .from('padron_imss')
          .select('*')
          .eq('apellido_paterno', pat);

        if (mat) {
          query = query.eq('apellido_materno', mat);
        }
        if (nom) {
          // Búsqueda por prefijo para aprovechar el índice compuesto (apellido_paterno, apellido_materno, nombre)
          query = query.gte('nombre', nom).lt('nombre', `${nom}\uffff`);
        }

        const { data, error: dbError } = await query.limit(80);
        if (dbError) throw dbError;

        setRecords(deduplicarRegistros((data as PadronRecord[]) || []).slice(0, 25));
        setSearched(true);
      } catch (err: any) {
        console.error(err);
        setError("Ocurrió un error al buscar por nombre en el padrón.");
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-12 text-neutral-100 font-sans max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* CABECERA */}
      <div className="bg-neutral-900/50 p-5 sm:p-8 rounded-[2rem] sm:rounded-[3rem] border border-neutral-800 shadow-2xl space-y-6 sm:space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-indigo-500/20 rounded-2xl flex items-center justify-center border border-indigo-500/30 flex-shrink-0">
              <Search className="w-6 h-6 text-indigo-400" />
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter text-white">Consulta IMSS</h2>
              <p className="text-neutral-500 text-xs sm:text-sm font-bold uppercase tracking-widest mt-1">Buscador de Padrón y Datos Registrados</p>
            </div>
          </div>

          {/* BOTÓN PARA ALTERNAR BÚSQUEDA POR NOMBRE */}
          <button
            type="button"
            onClick={() => {
              setModoBusqueda(prev => (prev === 'clave' ? 'nombre' : 'clave'));
              setError("");
              setRecords([]);
              setSearched(false);
            }}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider transition-all self-start sm:self-center ${
              modoBusqueda === 'nombre'
                ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-900/30'
                : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:text-white hover:border-indigo-500/50'
            }`}
          >
            <Users className="w-4 h-4" />
            {modoBusqueda === 'nombre' ? 'Buscar por CURP / RFC / NSS / Tel.' : 'Buscar por Nombre'}
          </button>
        </div>

        {/* FORMULARIO DE BÚSQUEDA */}
        <form onSubmit={handleSearch} className="space-y-4">
          {modoBusqueda === 'clave' ? (
            <div className="flex flex-col space-y-2">
              <label className="text-xs font-black uppercase text-neutral-400 tracking-widest ml-2">
                Buscar por CURP, RFC (10), NSS (11 dígitos) o Teléfono (10 dígitos)
              </label>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="flex-1 relative flex items-center">
                  <Search className="w-5 h-5 text-neutral-500 absolute left-4 pointer-events-none" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="EJ: OIMJ560922, 01503123554, 4491422917 o CURP"
                    required
                    maxLength={18}
                    className="w-full bg-black/40 border border-neutral-800 rounded-2xl pl-12 pr-4 py-4 outline-none focus:border-indigo-500 text-sm font-bold text-white placeholder:text-neutral-700 tracking-widest transition-colors uppercase"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-black uppercase tracking-widest px-8 py-4 rounded-2xl transition-all shadow-xl shadow-indigo-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Buscando...
                    </>
                  ) : (
                    'Buscar'
                  )}
                </button>
              </div>
              <p className="text-[10px] text-neutral-500 ml-2 uppercase font-bold">
                Introduce Teléfono (10 dígitos), RFC (10 caracteres), NSS (11 dígitos) o CURP (18 caracteres)
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex flex-col space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-neutral-400 tracking-widest ml-2">
                    Apellido Paterno *
                  </label>
                  <input
                    type="text"
                    value={apellidoPaterno}
                    onChange={(e) => setApellidoPaterno(e.target.value)}
                    placeholder="EJ: MARTINEZ"
                    required
                    className="w-full bg-black/40 border border-neutral-800 rounded-2xl px-4 py-3.5 outline-none focus:border-indigo-500 text-sm font-bold text-white placeholder:text-neutral-700 uppercase transition-colors"
                  />
                </div>
                <div className="flex flex-col space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-neutral-400 tracking-widest ml-2">
                    Apellido Materno
                  </label>
                  <input
                    type="text"
                    value={apellidoMaterno}
                    onChange={(e) => setApellidoMaterno(e.target.value)}
                    placeholder="EJ: VELASCO"
                    className="w-full bg-black/40 border border-neutral-800 rounded-2xl px-4 py-3.5 outline-none focus:border-indigo-500 text-sm font-bold text-white placeholder:text-neutral-700 uppercase transition-colors"
                  />
                </div>
                <div className="flex flex-col space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-neutral-400 tracking-widest ml-2">
                    Nombre(s)
                  </label>
                  <input
                    type="text"
                    value={nombreBusqueda}
                    onChange={(e) => setNombreBusqueda(e.target.value)}
                    placeholder="EJ: JUAN CARLOS"
                    className="w-full bg-black/40 border border-neutral-800 rounded-2xl px-4 py-3.5 outline-none focus:border-indigo-500 text-sm font-bold text-white placeholder:text-neutral-700 uppercase transition-colors"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[10px] text-neutral-500 ml-2 uppercase font-bold">
                  Escribe sin acentos tal como aparece en documentos oficiales. Apellido Paterno es obligatorio.
                </p>
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-black uppercase tracking-widest px-8 py-3.5 rounded-2xl transition-all shadow-xl shadow-indigo-900/20 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Buscando...
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      Buscar por Nombre
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </form>

        {/* ERROR DE VALIDACIÓN */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl text-sm font-bold uppercase flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 flex-shrink-0" />
            {error}
          </div>
        )}

        {/* VISTA DE RESULTADOS */}
        {searched && (
          <div className="pt-6 border-t border-neutral-800 animate-in fade-in zoom-in-95 duration-500 space-y-6">
            {records.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 ml-2">
                  <div className="flex items-center gap-3 text-emerald-400 font-black uppercase text-sm tracking-wider">
                    <UserCheck className="w-5 h-5" />
                    {records.length === 1
                      ? 'Registro Encontrado'
                      : `${records.length} Registros Encontrados`}
                  </div>
                  {records.length >= 25 && (
                    <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                      Mostrando los primeros 25 • Agrega Apellido Materno o Nombre para afinar
                    </span>
                  )}
                </div>

                <div className="space-y-6">
                  {records.map((record, idx) => {
                    const rfcMostrar = record.rfc || (record.curp ? record.curp.slice(0, 10) : '—');
                    const telefonoEnmascarado = enmascararTelefono(record.telefono);
                    const correoValido = record.correo && record.correo.trim() !== '' ? record.correo.trim() : '';
                    const nssValido = record.nss && record.nss.trim() !== '' ? record.nss.trim() : '';
                    const keyPrefix = `${record.id || idx}`;

                    return (
                      <div key={keyPrefix} className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-black/30 p-6 sm:p-8 rounded-3xl border border-neutral-800">
                        {/* Nombre */}
                        <div className="space-y-1 md:col-span-2">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">Nombre Completo</span>
                          <p className="text-xl sm:text-2xl font-black text-white uppercase tracking-tight">
                            {record.nombre} {record.apellido_paterno} {record.apellido_materno}
                          </p>
                        </div>

                        {/* Teléfono (enmascarado: solo últimos 4 dígitos como validación) */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5 text-emerald-400" /> Teléfono (Validación)
                          </span>
                          <p className={`text-lg font-black mt-1 tracking-widest ${telefonoEnmascarado ? 'text-emerald-400' : 'text-neutral-500 text-sm uppercase'}`}>
                            {telefonoEnmascarado || 'Sin telefono'}
                          </p>
                        </div>

                        {/* NSS */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4 flex items-end justify-between gap-3">
                          <div>
                            <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                              <Hash className="w-3.5 h-3.5 text-indigo-400" /> NSS
                            </span>
                            <p className={`text-lg font-black mt-1 tracking-widest ${nssValido ? 'text-white select-all' : 'text-neutral-500 text-sm uppercase'}`}>
                              {nssValido || 'No registrado'}
                            </p>
                          </div>
                          {nssValido && (
                            <button
                              type="button"
                              onClick={() => handleCopy(nssValido, `${keyPrefix}-nss`)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-wider transition-all ${
                                copiedKey === `${keyPrefix}-nss`
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                              }`}
                            >
                              {copiedKey === `${keyPrefix}-nss` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              {copiedKey === `${keyPrefix}-nss` ? 'Copiado' : 'Copiar'}
                            </button>
                          )}
                        </div>

                        {/* CURP */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-neutral-400" /> CURP
                          </span>
                          <p className="text-sm font-black text-white tracking-widest uppercase select-all">
                            {record.curp || '—'}
                          </p>
                        </div>

                        {/* RFC */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-neutral-400" /> RFC (10 Dígitos)
                          </span>
                          <p className="text-sm font-black text-white tracking-widest uppercase select-all">
                            {rfcMostrar}
                          </p>
                        </div>

                        {/* Tipo de Pensión */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                            <BadgeInfo className="w-3.5 h-3.5 text-amber-400" /> Tipo de Pensión
                          </span>
                          <p className="mt-1">
                            <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20">
                              {formatTipoPension(record.tipo_pension)}
                            </span>
                          </p>
                        </div>

                        {/* Tipo de Cliente */}
                        <div className="space-y-1 border-t border-neutral-800/50 pt-4">
                          <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-neutral-400" /> Tipo de Cliente
                          </span>
                          <p className="mt-1">
                            <span className="inline-flex px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-neutral-800 text-neutral-300 border border-neutral-700">
                              {record.tipo_cliente || "PENSIONADO"}
                            </span>
                          </p>
                        </div>

                        {/* Correo Registrado */}
                        <div className="space-y-1 md:col-span-2 border-t border-neutral-800/50 pt-4 flex flex-col sm:flex-row justify-between sm:items-end gap-4">
                          <div>
                            <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                              <Mail className="w-3.5 h-3.5 text-indigo-400" /> Correo Registrado
                            </span>
                            <p className={`mt-1 break-all ${correoValido ? 'text-lg font-bold text-indigo-400 select-all' : 'text-sm font-bold text-neutral-500 uppercase'}`}>
                              {correoValido || 'Sin correo registrado'}
                            </p>
                          </div>
                          {correoValido && (
                            <button
                              type="button"
                              onClick={() => handleCopy(correoValido, `${keyPrefix}-mail`)}
                              className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider transition-all ${
                                copiedKey === `${keyPrefix}-mail`
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
                              }`}
                            >
                              {copiedKey === `${keyPrefix}-mail` ? (
                                <>
                                  <Check className="w-4 h-4" /> Copiado
                                </>
                              ) : (
                                <>
                                  <Copy className="w-4 h-4" /> Copiar Correo
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="py-16 text-center border-2 border-dashed border-neutral-800 rounded-3xl bg-neutral-900/20">
                <Inbox className="w-12 h-12 text-neutral-700 mx-auto mb-3" />
                <h4 className="text-neutral-500 font-black uppercase tracking-widest text-sm">Sin Coincidencias</h4>
                <p className="text-neutral-600 text-xs mt-1 uppercase font-bold">
                  No se encontró ningún registro con los datos ingresados.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
