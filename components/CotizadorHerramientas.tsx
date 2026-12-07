"use client";
import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Calculator, Plus, Trash2, Loader2, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

interface CreditoALiquidar {
  id: number;
  plazo: number;
  tasa: number;
  cat: number;
  pagosAplicados: number;
  saldo: number;
  descuentoActual: number;
}

interface ReglasType {
  [key: string]: number;
}

interface Oferta {
  id: string;
  id_oferta: string;
  plazo: number;
  monto: number;
  descuento: number;
  tasa: number;
  cat_valor: number;
  marca: string;
  cobroSeguro?: number;
  tipoCobroSeguro?: '12_MESES' | 'PLAZO_TOTAL' | null;
}

export const CotizadorHerramientas = () => {
  const [capacidadTotal, setCapacidadTotal] = useState<number>(1000);
  const [montoSolicitar, setMontoSolicitar] = useState<number>(0);
  const [fechaNacimiento, setFechaNacimiento] = useState<string>('');
  const [convenio, setConvenio] = useState<string>('IMSS PENSIONADOS');
  const [tipoTramite, setTipoTramite] = useState<string>('CNCA INTERNO');
  const [genero, setGenero] = useState<string>('HOMBRE');
  const [tipoPension, setTipoPension] = useState<string>('CESANTIA');
  const [creditos, setCreditos] = useState<CreditoALiquidar[]>([]);
  const [reglas, setReglas] = useState<ReglasType>({});
  const [loading, setLoading] = useState(false);
  const [calculando, setCalculando] = useState(false);
  const [resultados, setResultados] = useState<Record<string, Oferta[]>>({});
  const [erroresMarcas, setErroresMarcas] = useState<Record<string, string>>({});
  const [marcasEvaluadas, setMarcasEvaluadas] = useState<string[]>([]);
  const [plazoSeleccionado, setPlazoSeleccionado] = useState<number | null>(null);

  const plazosDisponibles = Array.from(
    new Set(
      Object.values(resultados)
        .flat()
        .map(o => Number(o.plazo))
        .filter(p => !isNaN(p) && p > 0)
    )
  ).sort((a, b) => b - a);

  useEffect(() => {
    if (plazosDisponibles.length > 0) {
      setPlazoSeleccionado(plazosDisponibles[0]);
    } else {
      setPlazoSeleccionado(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultados]);

  // Refs para garantizar que calcularOfertas siempre use los valores más recientes
  const convenioRef = useRef(convenio);
  const tipoTramiteRef = useRef(tipoTramite);
  const generoRef = useRef(genero);
  const tipoPensionRef = useRef(tipoPension);
  convenioRef.current = convenio;
  tipoTramiteRef.current = tipoTramite;
  generoRef.current = genero;
  tipoPensionRef.current = tipoPension;

  // Caché en memoria de tablas_cotizador por (convenio|tramite), validado con firma de archivos_cargados + conteo exacto
  const cacheTablasRef = useRef<Record<string, { firma: string; filas: any[] }>>({});

  // Cargar reglas iniciales
  useEffect(() => {
    const fetchReglas = async () => {
      setLoading(true);
      const { data, error } = await supabase.from('reglas_cotizador').select('*');
      if (data) {
        const r: ReglasType = {};
        data.forEach((row: any) => {
          r[row.regla_key] = Number(row.regla_value);
        });
        setReglas(r);
      }
      setLoading(false);
    };
    fetchReglas();
  }, []);

  const agregarCredito = () => {
    if (creditos.length >= 5) return;
    setCreditos([...creditos, { id: Date.now(), plazo: 0, tasa: 0, cat: 0, pagosAplicados: 0, saldo: 0, descuentoActual: 0 }]);
  };

  const actualizarCredito = (id: number, field: keyof CreditoALiquidar, value: number) => {
    setCreditos(creditos.map(c => c.id === id ? { ...c, [field]: value } : c));
  };

  const eliminarCredito = (id: number) => {
    setCreditos(creditos.filter(c => c.id !== id));
  };

  // Helper para Incremento de Plazo
  const getMinPlazo = (plazoAnt: number) => {
    if (plazoAnt <= 12) return 36;
    if (plazoAnt <= 24) return 48;
    if (plazoAnt <= 36) return 54;
    if (plazoAnt <= 48) return 54;
    if (plazoAnt <= 54) return 60;
    return 999; // Bloqueado si ya es 60
  };

  // Helper para obtener la fecha de nacimiento como Date (a partir de YYYY-MM-DD o DD/MM/YYYY)
  const parsearFechaNacimiento = (fechaStr: string): Date | null => {
    if (!fechaStr) return null;
    let anio = 0, mes = 0, dia = 0;
    if (fechaStr.includes('/')) {
      const partes = fechaStr.split('/');
      if (partes.length !== 3) return null;
      dia = parseInt(partes[0], 10);
      mes = parseInt(partes[1], 10);
      anio = parseInt(partes[2], 10);
    } else if (fechaStr.includes('-')) {
      const partes = fechaStr.split('-');
      if (partes.length !== 3) return null;
      anio = parseInt(partes[0], 10);
      mes = parseInt(partes[1], 10);
      dia = parseInt(partes[2], 10);
    } else {
      return null;
    }
    if (!anio || !mes || !dia || anio < 1900) return null;
    const fecha = new Date(anio, mes - 1, dia);
    if (isNaN(fecha.getTime()) || fecha > new Date()) return null;
    return fecha;
  };

  // Verifica si al finalizar el plazo (en meses) la persona ya superó la edad crítica (años + meses/días > edadCritica)
  const excedeEdadCritica = (fechaNac: Date, plazoEnMeses: number, edadCriticaAnios: number): boolean => {
    const hoy = new Date();
    const hoyNormalizado = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    // Fecha exacta en la que la persona cumple la edad crítica (ej. 85 años)
    const fechaLimiteEdad = new Date(
      fechaNac.getFullYear() + edadCriticaAnios,
      fechaNac.getMonth(),
      fechaNac.getDate()
    );
    // Fecha en la que terminaría de pagar el crédito
    const mesesEnteros = Math.floor(plazoEnMeses);
    const diasExtra = Math.round((plazoEnMeses - mesesEnteros) * 30);
    const fechaFinCredito = new Date(
      hoyNormalizado.getFullYear(),
      hoyNormalizado.getMonth() + mesesEnteros,
      hoyNormalizado.getDate() + diasExtra
    );
    return fechaFinCredito > fechaLimiteEdad;
  };

  // Calcula la edad en años cumplidos al día de hoy
  const obtenerEdadCumplida = (fechaNac: Date): number => {
    const hoy = new Date();
    let edad = hoy.getFullYear() - fechaNac.getFullYear();
    const m = hoy.getMonth() - fechaNac.getMonth();
    if (m < 0 || (m === 0 && hoy.getDate() < fechaNac.getDate())) {
      edad--;
    }
    return edad;
  };

  // Determina si aplica cobro de seguro y qué modalidad ('PLAZO_TOTAL' | '12_MESES' | null)
  const determinarModalidadSeguro = (
    conv: string,
    tramite: string,
    gen: string,
    pension: string,
    fechaNac: Date,
    plazoEnMeses: number
  ): 'PLAZO_TOTAL' | '12_MESES' | null => {
    if (conv !== 'IMSS PENSIONADOS') return null;

    const esHombreVejezOInvalidez = gen === 'HOMBRE' && (pension === 'VEJEZ' || pension === 'INVALIDEZ');

    // Clientes distintos a Hombre con pensión Vejez o Invalidez (Mujeres o Hombres con otra pensión):
    // Aplica a TODOS los trámites (incluyendo CNCA e INTERCOMPAÑÍA).
    // Si Edad actual + Plazo supera los 80 años exactos -> cobro de seguro por 1 año (12 meses)
    if (!esHombreVejezOInvalidez) {
      if (excedeEdadCritica(fechaNac, plazoEnMeses, 80)) {
        return '12_MESES';
      }
      return null;
    }

    // Regla 3 para Hombre Vejez / Invalidez (Prioridad alta, aplica para TODOS los trámites incluyendo CNCA e INTERCOMPAÑÍA):
    // Si fecha de nacimiento + plazo supera los 75 años exactos -> 100% del cálculo del seguro
    if (excedeEdadCritica(fechaNac, plazoEnMeses, 75)) {
      return 'PLAZO_TOTAL';
    }

    // Para CNCA e INTERCOMPAÑÍA solo aplica la Regla 3 en Hombre Vejez / Invalidez
    if (tramite === 'CNCA' || tramite === 'INTERCOMPAÑÍA') {
      return null;
    }

    const edadCumplida = obtenerEdadCumplida(fechaNac);

    // Regla 1: Hombres con pensión VEJEZ entre 66 y 75 años -> primeros 12 meses
    if (pension === 'VEJEZ' && edadCumplida >= 66 && edadCumplida <= 75) {
      return '12_MESES';
    }

    // Regla 2: Hombres con pensión INVALIDEZ entre 51 y 70 años -> primeros 12 meses
    if (pension === 'INVALIDEZ' && edadCumplida >= 51 && edadCumplida <= 70) {
      return '12_MESES';
    }

    return null;
  };

  // Redondeo financiero a 2 decimales idéntico a REDONDEAR(..., 2) de Excel
  const redondear2 = (valor: number): number => {
    return Math.round((valor + Number.EPSILON) * 100) / 100;
  };

  // Obtiene la tasa manual configurada en el Panel de Administrador para el cálculo de seguro
  const obtenerTasaSeguroConfigurada = (
    marca: string,
    idOferta: string,
    plazoMeses: number,
    tasaFallback: number
  ): number => {
    const idUpper = (idOferta || '').toUpperCase();
    const marcaUpper = (marca || '').toUpperCase();

    if (marcaUpper === 'CONSUBANCO') {
      if (idUpper.includes('VIP')) {
        return reglas['tasa_seguro_csb_60_vip'] ?? tasaFallback;
      }
      if (idUpper.includes('ESPECIAL')) {
        return reglas['tasa_seguro_csb_60_especial'] ?? tasaFallback;
      }
      return reglas[`tasa_seguro_csb_${plazoMeses}`] ?? tasaFallback;
    }

    if (marcaUpper === 'OPCIPRES') {
      if (idUpper.includes('MAX')) {
        return reglas['tasa_seguro_opc_60_max'] ?? tasaFallback;
      }
      if (idUpper.includes('ESPECIAL')) {
        return reglas['tasa_seguro_opc_60_especial'] ?? tasaFallback;
      }
      return reglas[`tasa_seguro_opc_${plazoMeses}`] ?? tasaFallback;
    }

    return tasaFallback;
  };

  // Calcula el monto del seguro replicando exactamente la tabla de amortización del Excel (con REDONDEAR en cada celda)
  const calcularMontoSeguro = (
    montoBruto: number,
    plazoMeses: number,
    tasaPorcentaje: number,
    modalidad: 'PLAZO_TOTAL' | '12_MESES' | null
  ): number => {
    if (!modalidad || montoBruto <= 0 || plazoMeses <= 0) return 0;

    const IVA = 0.16;
    const FACTOR_SEGURO = 1.7571 / 1000;
    const iMensual = tasaPorcentaje / 100;
    const iConIva = iMensual * (1 + IVA);

    // B9: =REDONDEAR(PAGO(D8, B7, B6), 2)
    const pmt = iConIva > 0
      ? redondear2((montoBruto * iConIva) / (1 - Math.pow(1 + iConIva, -plazoMeses)))
      : redondear2(montoBruto / plazoMeses);

    let valorInicial = redondear2(montoBruto);
    let sumaPrimerAnio = 0;
    let sumaPlazoTotal = 0;

    for (let periodo = 1; periodo <= plazoMeses; periodo++) {
      // C: =REDONDEAR(-$B$9, 2)
      const pago = pmt;
      // D: =REDONDEAR(B * $B$8, 2)
      const pagoInteres = redondear2(valorInicial * iMensual);
      // E: =REDONDEAR(D * $D$7, 2)
      const pagoIva = redondear2(pagoInteres * IVA);
      // F: =REDONDEAR(C - D - E, 2)
      const pagoPrincipal = redondear2(pago - pagoInteres - pagoIva);
      // G: =REDONDEAR(B - F, 2)
      const valorFinal = redondear2(valorInicial - pagoPrincipal);
      // H: =REDONDEAR(B + D + E, 2)
      const valorAsegurable = redondear2(valorInicial + pagoInteres + pagoIva);
      // I: =REDONDEAR(H * $I$10 / 1000, 2)
      const primaPeriodo = redondear2(valorAsegurable * FACTOR_SEGURO);

      if (periodo <= 12) {
        sumaPrimerAnio = redondear2(sumaPrimerAnio + primaPeriodo);
      }
      sumaPlazoTotal = redondear2(sumaPlazoTotal + primaPeriodo);

      // B(siguiente): =REDONDEAR(G, 2)
      valorInicial = valorFinal;
    }

    return modalidad === '12_MESES' ? sumaPrimerAnio : sumaPlazoTotal;
  };

  // MOTOR DE CÁLCULO
  const calcularOfertas = async () => {
    // Leer valores actuales de los refs para evitar closures obsoletos
    const convenio = convenioRef.current;
    const tipoTramite = tipoTramiteRef.current;
    const generoActual = generoRef.current;
    const tipoPensionActual = tipoPensionRef.current;

    const fechaNac = parsearFechaNacimiento(fechaNacimiento);
    if (!fechaNac) {
      alert('Por favor ingresa una fecha de nacimiento válida (dd/mm/aaaa).');
      return;
    }

    setCalculando(true);
    setResultados({});
    setErroresMarcas({});

    // 1. Verificar firma ligera (conteo exacto + lista de archivos activos) para saber si el caché en memoria es 100% válido
    const cacheKey = `${convenio}__${tipoTramite}`;
    let tablasRaw: any[] = [];

    const [{ count: totalFilasEsperadas, error: countError }, { data: archivosActivos }] = await Promise.all([
      supabase
        .from('tablas_cotizador')
        .select('id', { count: 'exact', head: true })
        .eq('tramite', tipoTramite)
        .eq('convenio', convenio),
      supabase
        .from('archivos_cargados')
        .select('id,fecha_carga')
        .eq('tramite', tipoTramite)
        .eq('convenio', convenio)
        .order('id')
    ]);

    const firmaActual = `${totalFilasEsperadas ?? -1}|${(archivosActivos || []).map(a => `${a.id}:${a.fecha_carga}`).join(',')}`;
    const entradaCache = cacheTablasRef.current[cacheKey];

    if (
      !countError &&
      totalFilasEsperadas &&
      totalFilasEsperadas > 0 &&
      entradaCache &&
      entradaCache.firma === firmaActual &&
      entradaCache.filas.length === totalFilasEsperadas
    ) {
      // Caché 100% verificado y vigente
      tablasRaw = entradaCache.filas;
    } else {
      // 2. Descargar todas las páginas en lotes paralelos de 6 peticiones con reintentos individuales por página
      const step = 1000;
      const maxRetries = 2;

      const descargarPagina = async (from: number): Promise<any[]> => {
        let ultimoError: any = null;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          const { data, error } = await supabase
            .from('tablas_cotizador')
            .select('id,id_oferta,plazo,monto,descuento,tasa,cat_valor,marca')
            .eq('tramite', tipoTramite)
            .eq('convenio', convenio)
            .order('id')
            .range(from, from + step - 1);

          if (!error && data) return data;
          ultimoError = error;
          if (attempt < maxRetries) {
            await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
          }
        }
        throw ultimoError || new Error(`Error al descargar rango ${from}`);
      };

      try {
        if (!countError && typeof totalFilasEsperadas === 'number') {
          if (totalFilasEsperadas === 0) {
            tablasRaw = [];
          } else {
            const totalPaginas = Math.ceil(totalFilasEsperadas / step);
            const offsets = Array.from({ length: totalPaginas }, (_, idx) => idx * step);
            const batchSize = 6;
            const acumulado: any[] = [];

            for (let i = 0; i < offsets.length; i += batchSize) {
              const loteOffsets = offsets.slice(i, i + batchSize);
              const resultadosLote = await Promise.all(loteOffsets.map(offset => descargarPagina(offset)));
              for (const pagina of resultadosLote) {
                acumulado.push(...pagina);
              }
            }
            tablasRaw = acumulado;
          }
        } else {
          // Fallback secuencial en caso de que el conteo head falle
          let hasMore = true;
          let from = 0;
          while (hasMore) {
            const data = await descargarPagina(from);
            if (data.length === 0) {
              hasMore = false;
            } else {
              tablasRaw.push(...data);
              from += step;
              if (data.length < step) hasMore = false;
            }
          }
        }

        // Guardar en caché solo si descargamos exactamente todas las filas esperadas
        if (tablasRaw.length > 0 && (!totalFilasEsperadas || tablasRaw.length === totalFilasEsperadas)) {
          cacheTablasRef.current[cacheKey] = {
            firma: firmaActual,
            filas: tablasRaw
          };
        }
      } catch (err) {
        console.error('[Cotizador] Error descargando tablas:', err);
      }
    }

    if (tablasRaw.length === 0) {
      alert(`No hay tablas de cotización cargadas en el sistema para el convenio "${convenio}" y trámite "${tipoTramite}".`);
      setCalculando(false);
      return;
    }

    console.log(`Total filas cargadas: ${tablasRaw.length}`);
    const marcasDisponibles = Array.from(new Set(tablasRaw.map((o: any) => o.marca)));
    console.log(`Marcas disponibles:`, marcasDisponibles);

    const totalSaldos = creditos.reduce((acc, c) => acc + c.saldo, 0);
    const capacidadTotalizada = montoSolicitar > 0 ? 0 : capacidadTotal + creditos.reduce((acc, c) => acc + c.descuentoActual, 0);

    const resultadosTemp: Record<string, Oferta[]> = {};
    const erroresTemp: Record<string, string> = {};

    const esQuincenal = convenio === 'IMSS BIENESTAR' || convenio === 'GOB CDMX' || convenio === 'GEM' || convenio === 'SEP' || convenio === 'IEEPO';

    marcasDisponibles.forEach(marca => {
      // 1. Filtrar las ofertas de esta marca
      const ofertasMarca = tablasRaw.filter((o: any) => o.marca === marca);
      
      // 2. Evaluaciones por cada oferta individual
      const ofertasViables: Oferta[] = [];
      let errorPrincipal = "";

      // Evaluaremos oferta por oferta
      for (const oferta of ofertasMarca) {
        // Plazo en meses (si es quincenal: 2 quincenas = 1 mes)
        const plazoEnMeses = esQuincenal ? (Number(oferta.plazo) / 2) : Number(oferta.plazo);

        // A. REGLAS GENERALES RÁPIDAS (Antes de calcular tabla de amortización de seguro)
        if (montoSolicitar > 0) {
          // Modo "Monto a Solicitar": Mostrar ÚNICAMENTE las ofertas cuyo MONTO BRUTO sea exactamente el monto solicitado
          if (Number(oferta.monto) !== montoSolicitar) {
            errorPrincipal = `El monto bruto ($${oferta.monto}) no es exactamente el monto solicitado ($${montoSolicitar})`;
            continue;
          }
        } else {
          // Filtro rápido preliminar sin seguro (si ni siquiera sin seguro alcanza el diferencial mínimo, descartar antes de correr amortización)
          const difMin = reglas['diferencial_neto_minimo'] || 5000;
          if (Number(oferta.monto) - totalSaldos < difMin) {
            errorPrincipal = `Neto inferior a $${difMin}`;
            continue;
          }
        }

        // Edad Crítica (75 para IMSS BIENESTAR, GOB CDMX, GEM, SEP e IEEPO; 80 para MiDinerito;
        // en IMSS PENSIONADOS: 80 para Hombre con pensión Vejez o Invalidez, y 85 para el resto)
        const esHombreVejezOInvalidez =
          convenio === 'IMSS PENSIONADOS' &&
          generoActual === 'HOMBRE' &&
          (tipoPensionActual === 'VEJEZ' || tipoPensionActual === 'INVALIDEZ');

        const edadCritica = convenio === 'MiDinerito'
          ? (reglas['midinerito_edad_critica_maxima'] || 80)
          : esQuincenal 
          ? (convenio === 'GOB CDMX' 
              ? (reglas['gob_cdmx_edad_critica_maxima'] || 75) 
              : convenio === 'GEM'
              ? (reglas['gem_edad_critica_maxima'] || 75)
              : convenio === 'SEP'
              ? (reglas['sep_edad_critica_maxima'] || 75)
              : convenio === 'IEEPO'
              ? (reglas['ieepo_edad_critica_maxima'] || 75)
              : (reglas['imss_bienestar_edad_critica_maxima'] || 75)) 
          : esHombreVejezOInvalidez
          ? 80
          : (reglas['edad_critica_maxima'] || 85);
        if (excedeEdadCritica(fechaNac, plazoEnMeses, edadCritica)) {
          errorPrincipal = `Edad Crítica excedida (${edadCritica} años)`;
          continue;
        }

        // Plazo Máximo (la regla se especifica en meses, ej. 60 meses = 120 quincenas)
        const plazoMaxMeses = reglas['plazo_maximo'] || 60;
        if (plazoEnMeses > plazoMaxMeses) {
          errorPrincipal = `Plazo mayor al permitido (${plazoMaxMeses} meses)`;
          continue;
        }

        // Capacidad (se ignora si estamos pidiendo por monto a solicitar)
        if (montoSolicitar === 0 && Number(oferta.descuento) > capacidadTotalizada) {
          errorPrincipal = `Descuento supera la Capacidad (${capacidadTotalizada})`;
          continue;
        }

        // Cálculo de seguro (IMSS PENSIONADOS - HOMBRE - VEJEZ / INVALIDEZ) solo para ofertas que ya pasaron capacidad y edad
        const modalidadSeguro = determinarModalidadSeguro(
          convenio,
          tipoTramite,
          generoActual,
          tipoPensionActual,
          fechaNac,
          plazoEnMeses
        );
        const tasaSeguro = obtenerTasaSeguroConfigurada(
          marca,
          oferta.id_oferta,
          plazoEnMeses,
          Number(oferta.tasa)
        );
        const cobroSeguro = calcularMontoSeguro(
          Number(oferta.monto),
          plazoEnMeses,
          tasaSeguro,
          modalidadSeguro
        );

        // Validar diferencial neto final descontando el seguro
        if (montoSolicitar === 0) {
          const difMin = reglas['diferencial_neto_minimo'] || 5000;
          const neto = Number(oferta.monto) - totalSaldos - cobroSeguro;
          if (neto < difMin) {
            errorPrincipal = `Neto inferior a $${difMin}`;
            continue;
          }
        }

        // B. REGLA DE PAGOS MÍNIMOS Y MEJORA DE CAT (Excluye CNCA Interno y convenios sin regla de mejora como IMSS BIENESTAR, GOB CDMX, GEM, SEP e IEEPO)
        if (['CNCA', 'INTERCOMPAÑÍA', 'LCOM TERCEROS'].includes(tipoTramite) && creditos.length > 0) {
          // GOB CDMX, GEM, SEP e IEEPO solo requieren 3 pagos aplicados para CNCA e INTERCOMPAÑÍA
          const pagosMinimos = (convenio === 'GOB CDMX' || convenio === 'GEM' || convenio === 'SEP' || convenio === 'IEEPO') ? 3 : 24;
          const tienePagosSuficientes = creditos.every(c => c.pagosAplicados >= pagosMinimos);
          if (!tienePagosSuficientes) {
            errorPrincipal = `Se requieren mínimo ${pagosMinimos} pagos aplicados en los créditos a liquidar`;
            continue;
          }
        }

        if (tipoTramite !== 'CNCA INTERNO' && convenio !== 'IMSS BIENESTAR' && convenio !== 'GOB CDMX' && convenio !== 'GEM' && convenio !== 'SEP' && convenio !== 'IEEPO') {
          // Tomamos el CAT más bajo (el mejor CAT que tiene actualmente el cliente) para asegurar que la nueva oferta sea mejor que TODAS sus deudas.
          const catAnterior = creditos.length > 0 ? Math.min(...creditos.map(c => c.cat)) : 0;
          
          if (creditos.length > 0) {
            if (tipoTramite === 'CNCA') {
              if (Number(oferta.cat_valor) >= catAnterior) {
                errorPrincipal = "El nuevo CAT no es menor al anterior";
                continue;
              }
            } else if (tipoTramite === 'INTERCOMPAÑÍA' || tipoTramite === 'LCOM TERCEROS') {
              const mejoraReq = reglas['mejora_cat_intercompania'] || 0.50; // ej. 50% - 0.5% = 49.5%
              if (Number(oferta.cat_valor) > (catAnterior - mejoraReq)) {
                errorPrincipal = `CAT no mejora por al menos ${mejoraReq}%`;
                continue;
              }
            }
          }
        }

        // C. LÓGICA CNCA INTERNO (Atómica por crédito y marca)
        if (tipoTramite === 'CNCA INTERNO' && creditos.length > 0) {
          let capacidadDisponible = capacidadTotal;
          let todosPasan = true;

          for (const credito of creditos) {
            let pasaEsteCredito = false;
            let reqPlazoMinimo = 0;

            const baseKey = marca.toLowerCase();
            const tasaIdeal = reglas[`${baseKey}_tasa_ideal`] || 999;
            const tasaExt = reglas[`${baseKey}_tasa_extendida`] || 999;
            const pagosMin = reglas[`${baseKey}_pagos_aplicados_min`] || 999;
            const capReq = reglas[`${baseKey}_capacidad_requerida`] || 99999;

            if (credito.tasa <= tasaIdeal) pasaEsteCredito = true;
            else if (credito.pagosAplicados >= pagosMin && credito.tasa <= tasaExt) pasaEsteCredito = true;
            else if (capacidadDisponible >= capReq && credito.tasa <= tasaExt) {
              pasaEsteCredito = true;
              capacidadDisponible -= capReq; // Consume la capacidad!
            } else {
              // Intento por Incremento de Plazo
              reqPlazoMinimo = getMinPlazo(credito.plazo);
              if (Number(oferta.plazo) >= reqPlazoMinimo) {
                pasaEsteCredito = true;
              }
            }

            if (!pasaEsteCredito) {
              todosPasan = false;
              errorPrincipal = `Crédito con Tasa ${credito.tasa}% no cumple reglas base ni incremento de plazo.`;
              break;
            }
          }

          if (!todosPasan) continue;
        }

        // Si llegó hasta aquí, la oferta es Válida.
        ofertasViables.push({
          ...oferta,
          cobroSeguro,
          tipoCobroSeguro: modalidadSeguro
        });
      }

      // Agrupar por ID_OFERTA y PLAZO para mostrar todas las opciones de plazos de cada producto
      if (ofertasViables.length > 0) {
        const mejoresPorIdYPlazo: Record<string, Oferta> = {};
        ofertasViables.forEach(o => {
          const key = `${o.id_oferta}_${o.plazo}`;
          if (!mejoresPorIdYPlazo[key]) {
            mejoresPorIdYPlazo[key] = o;
          } else {
            if (montoSolicitar > 0) {
              if (Number(o.monto) < Number(mejoresPorIdYPlazo[key].monto)) {
                mejoresPorIdYPlazo[key] = o;
              }
            } else {
              if (Number(o.monto) > Number(mejoresPorIdYPlazo[key].monto)) {
                mejoresPorIdYPlazo[key] = o;
              }
            }
          }
        });
        // Ordenar por Plazo ascendentemente (del menor al mayor plazo) y, en empate de plazo, de la tasa más alta a la más baja
        resultadosTemp[marca] = Object.values(mejoresPorIdYPlazo).sort((a, b) => {
          const diffPlazo = Number(a.plazo) - Number(b.plazo);
          if (diffPlazo !== 0) return diffPlazo;
          const diffTasa = Number(b.tasa) - Number(a.tasa);
          if (diffTasa !== 0) return diffTasa;
          return a.id_oferta.localeCompare(b.id_oferta);
        });
      } else {
        erroresTemp[marca] = errorPrincipal || "No hay ofertas viables para este perfil.";
      }
    });

    setResultados(resultadosTemp);
    setErroresMarcas(erroresTemp);
    setMarcasEvaluadas(marcasDisponibles);
    setCalculando(false);
  };

  const totalSaldosFinal = creditos.reduce((acc, c) => acc + c.saldo, 0);

  if (loading) {
    return <div className="flex justify-center items-center h-64"><Loader2 className="animate-spin text-indigo-500 w-12 h-12" /></div>;
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 sm:gap-8 p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto animate-in fade-in slide-in-from-bottom-4 duration-700">
      
      {/* PANEL DE CAPTURA (IZQUIERDA) */}
      <div className="xl:col-span-4 space-y-6 bg-neutral-900/50 backdrop-blur-sm p-5 sm:p-8 rounded-[2rem] sm:rounded-[2.5rem] border border-neutral-800 shadow-2xl relative overflow-hidden">
        {/* Glow effect */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" />
        
        <h3 className="text-2xl font-black italic uppercase text-white flex items-center gap-2">
          <Calculator className="text-indigo-500" /> Originación
        </h3>
        
        <div className="space-y-5 relative z-10">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Capacidad de Pago</label>
              <div className="relative mt-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 font-bold">$</span>
                <input 
                  type="number" 
                  value={capacidadTotal === 0 ? '' : capacidadTotal} 
                  onChange={e => {
                    setCapacidadTotal(Number(e.target.value));
                    if (Number(e.target.value) > 0) setMontoSolicitar(0);
                  }} 
                  disabled={montoSolicitar > 0}
                  placeholder="0"
                  className="w-full bg-black/50 border border-neutral-800 rounded-2xl p-4 pl-8 text-white font-black outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all text-sm disabled:opacity-30" 
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Monto a Solicitar</label>
              <div className="relative mt-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 font-bold">$</span>
                <input 
                  type="number" 
                  value={montoSolicitar === 0 ? '' : montoSolicitar} 
                  onChange={e => {
                    setMontoSolicitar(Number(e.target.value));
                    if (Number(e.target.value) > 0) setCapacidadTotal(0);
                  }} 
                  disabled={capacidadTotal > 0}
                  placeholder="0"
                  className="w-full bg-black/50 border border-neutral-800 rounded-2xl p-4 pl-8 text-white font-black outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all text-sm disabled:opacity-30" 
                />
              </div>
            </div>
          </div>

          <div>
            <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Convenio</label>
            <select 
              value={convenio} 
              onChange={e => {
                const newConv = e.target.value;
                setConvenio(newConv);
                convenioRef.current = newConv;
                if (newConv === 'IMSS BIENESTAR' && (tipoTramite === 'CNCA INTERNO' || tipoTramite === 'LCOM TERCEROS')) {
                  setTipoTramite('NUEVO');
                  tipoTramiteRef.current = 'NUEVO';
                }
                if (newConv === 'GOB CDMX' && (tipoTramite === 'CNCA INTERNO' || tipoTramite === 'LCOM TERCEROS')) {
                  setTipoTramite('NUEVO');
                  tipoTramiteRef.current = 'NUEVO';
                }
                if (newConv === 'GEM' && (tipoTramite === 'CNCA INTERNO' || tipoTramite === 'LCOM TERCEROS')) {
                  setTipoTramite('NUEVO');
                  tipoTramiteRef.current = 'NUEVO';
                }
                if ((newConv === 'SEP' || newConv === 'IEEPO') && (tipoTramite === 'CNCA INTERNO' || tipoTramite === 'LCOM TERCEROS' || tipoTramite === 'INTERCOMPAÑÍA')) {
                  setTipoTramite('NUEVO');
                  tipoTramiteRef.current = 'NUEVO';
                }
                if (newConv === 'MiDinerito' && tipoTramite !== 'NUEVO') {
                  setTipoTramite('NUEVO');
                  tipoTramiteRef.current = 'NUEVO';
                }
              }} 
              className="w-full mt-1 bg-black/50 border border-neutral-800 rounded-2xl p-4 text-white font-black outline-none focus:border-indigo-500 text-sm"
            >
               <option value="IMSS PENSIONADOS">IMSS PENSIONADOS</option>
               <option value="IMSS BIENESTAR">IMSS BIENESTAR</option>
               <option value="GOB CDMX">GOB CDMX</option>
               <option value="GEM">GEM</option>
               <option value="SEP">SEP</option>
               <option value="IEEPO">IEEPO</option>
               <option value="MiDinerito">MiDinerito</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
               <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Fecha de Nacimiento</label>
               <input
                 type="date"
                 value={fechaNacimiento}
                 onChange={e => setFechaNacimiento(e.target.value)}
                 className="w-full mt-1 bg-black/50 border border-neutral-800 rounded-2xl p-4 text-white font-black outline-none focus:border-indigo-500 text-sm uppercase"
               />
            </div>
            <div>
               <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Trámite</label>
               <select value={tipoTramite} onChange={e => { setTipoTramite(e.target.value); tipoTramiteRef.current = e.target.value; }} className="w-full mt-1 bg-black/50 border border-neutral-800 rounded-2xl p-4 text-white font-black outline-none focus:border-indigo-500 text-sm">
                  <option value="NUEVO">NUEVO</option>
                  {convenio !== 'MiDinerito' && <option value="SEGUNDA DISP">SEGUNDA DISP</option>}
                  {convenio === 'IMSS PENSIONADOS' && <option value="CNCA INTERNO">CNCA INTERNO</option>}
                  {convenio !== 'MiDinerito' && <option value="CNCA">CNCA</option>}
                  {convenio !== 'SEP' && convenio !== 'IEEPO' && convenio !== 'MiDinerito' && <option value="INTERCOMPAÑÍA">INTERCOMPAÑÍA</option>}
                  {convenio === 'IMSS PENSIONADOS' && <option value="LCOM TERCEROS">LCOM TERCEROS</option>}
               </select>
            </div>
          </div>

          {convenio === 'IMSS PENSIONADOS' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Género</label>
                <select
                  value={genero}
                  onChange={e => setGenero(e.target.value)}
                  className="w-full mt-1 bg-black/50 border border-neutral-800 rounded-2xl p-4 text-white font-black outline-none focus:border-indigo-500 text-sm"
                >
                  <option value="HOMBRE">HOMBRE</option>
                  <option value="MUJER">MUJER</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-2">Tipo de Pensión</label>
                <select
                  value={tipoPension}
                  onChange={e => setTipoPension(e.target.value)}
                  className="w-full mt-1 bg-black/50 border border-neutral-800 rounded-2xl p-4 text-white font-black outline-none focus:border-indigo-500 text-sm"
                >
                  <option value="CESANTIA">CESANTIA</option>
                  <option value="VEJEZ">VEJEZ</option>
                  <option value="VIUDEZ">VIUDEZ</option>
                  <option value="ORFANDAD">ORFANDAD</option>
                  <option value="ASCENDIENTES">ASCENDIENTES</option>
                  <option value="VIUDEZ - ORFANDAD">VIUDEZ - ORFANDAD</option>
                  <option value="INCAPACIDAD PERMANENTE PARCIAL">INCAPACIDAD PERMANENTE PARCIAL</option>
                  <option value="INCAPACIDAD PERMANENTE TOTAL / INCAPACIDAD">INCAPACIDAD PERMANENTE TOTAL / INCAPACIDAD</option>
                  <option value="INVALIDEZ">INVALIDEZ</option>
                </select>
              </div>
            </div>
          )}
        </div>

        <div className="pt-6 border-t border-neutral-800/80">
          <div className="flex justify-between items-end mb-4">
            <h4 className="text-sm font-black text-neutral-300 uppercase tracking-widest">Créditos a Liquidar</h4>
            <span className="text-[10px] font-bold text-neutral-500 bg-neutral-900 px-2 py-1 rounded-lg border border-neutral-800">{creditos.length} de 5</span>
          </div>

          <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
            {creditos.map((c, i) => (
              <div key={c.id} className="bg-black/30 border border-neutral-800 rounded-2xl p-4 relative group hover:border-neutral-700 transition-colors">
                <button onClick={() => eliminarCredito(c.id)} className="absolute -right-2 -top-2 bg-red-500 hover:bg-red-600 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                  <Trash2 className="w-3 h-3" />
                </button>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">Saldo a Liquidar</label>
                    <input type="number" value={c.saldo === 0 ? '' : c.saldo} onChange={e => actualizarCredito(c.id, 'saldo', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                  <div>
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">Plazo Actual</label>
                    <input type="number" value={c.plazo === 0 ? '' : c.plazo} onChange={e => actualizarCredito(c.id, 'plazo', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                  <div>
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">Tasa (%)</label>
                    <input type="number" step="0.01" value={c.tasa === 0 ? '' : c.tasa} onChange={e => actualizarCredito(c.id, 'tasa', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                  <div>
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">Pagos Aplicados</label>
                    <input type="number" value={c.pagosAplicados === 0 ? '' : c.pagosAplicados} onChange={e => actualizarCredito(c.id, 'pagosAplicados', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                  <div>
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">Descuento Actual</label>
                    <input type="number" step="0.01" value={c.descuentoActual === 0 ? '' : c.descuentoActual} onChange={e => actualizarCredito(c.id, 'descuentoActual', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                  <div className="col-span-2">
                    <label className="text-[9px] text-neutral-500 font-bold uppercase">CAT (%)</label>
                    <input type="number" step="0.01" value={c.cat === 0 ? '' : c.cat} onChange={e => actualizarCredito(c.id, 'cat', Number(e.target.value))} className="w-full bg-neutral-900 rounded p-2 text-xs font-bold text-white border border-transparent focus:border-indigo-500 outline-none" />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {creditos.length < 5 && (
            <button 
              onClick={agregarCredito}
              className="w-full mt-4 py-3 bg-neutral-800/50 hover:bg-neutral-800 border border-neutral-700 border-dashed rounded-2xl text-xs font-black text-neutral-400 uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nuevo Crédito
            </button>
          )}

          <button 
            onClick={calcularOfertas}
            disabled={calculando}
            className="w-full mt-6 py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black uppercase tracking-widest shadow-[0_0_40px_-10px_rgba(79,70,229,0.5)] transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            {calculando ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Calculator className="w-5 h-5" /> Calcular Ofertas</>}
          </button>
          
          <button 
            onClick={() => {
              setCapacidadTotal(1000);
              setMontoSolicitar(0);
              setFechaNacimiento('');
              setConvenio('IMSS PENSIONADOS');
              setTipoTramite('CNCA INTERNO');
              setGenero('HOMBRE');
              setTipoPension('CESANTIA');
              setCreditos([]);
              setResultados({});
              setErroresMarcas({});
              setMarcasEvaluadas([]);
            }}
            disabled={calculando}
            className="w-full mt-3 py-4 bg-transparent hover:bg-neutral-800/80 border border-neutral-700 border-dashed text-neutral-400 hover:text-white rounded-2xl font-black uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            <Trash2 className="w-5 h-5" /> Limpiar Datos
          </button>
        </div>
      </div>

      {/* RESULTADOS MULTIMARCA (DERECHA) */}
      <div className="xl:col-span-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
           <h3 className="text-2xl sm:text-3xl font-black italic uppercase text-white">Matriz de Ofertas</h3>
           <div className="sm:text-right">
             <span className="block text-xs font-bold text-neutral-500 uppercase tracking-widest">Total a Liquidar</span>
             <span className="block text-xl font-black text-indigo-400">${totalSaldosFinal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
           </div>
        </div>

        {Object.keys(resultados).length === 0 && Object.keys(erroresMarcas).length === 0 ? (
          <div className="h-96 border-4 border-dashed border-neutral-800 rounded-[3rem] flex flex-col items-center justify-center text-neutral-600">
            <Calculator className="w-16 h-16 mb-4 opacity-50" />
            <p className="font-black uppercase tracking-widest">Ingresa datos y calcula</p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* SELECTOR DE PLAZO DISPONIBLE (DE MAYOR A MENOR) */}
            {plazosDisponibles.length > 0 && (() => {
              const esQuincenalUI = convenio === 'IMSS BIENESTAR' || convenio === 'GOB CDMX' || convenio === 'GEM' || convenio === 'SEP' || convenio === 'IEEPO';
              const unidadPlazo = esQuincenalUI ? 'Quincenas' : 'Meses';
              return (
                <div className="bg-neutral-900/60 border border-neutral-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest ml-1 whitespace-nowrap">
                    Plazos Disponibles:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {plazosDisponibles.map(plazo => {
                      const activo = plazoSeleccionado === plazo;
                      return (
                        <button
                          key={plazo}
                          type="button"
                          onClick={() => setPlazoSeleccionado(plazo)}
                          className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                            activo
                              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-900/30 scale-[1.02]'
                              : 'bg-black/40 border border-neutral-800 text-neutral-400 hover:text-white hover:border-indigo-500/50'
                          }`}
                        >
                          {plazo} {unidadPlazo}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Iterar sobre todas las marcas evaluadas */}
            {marcasEvaluadas.map(marca => {
              const ofertas = resultados[marca];
              const error = erroresMarcas[marca];
              
              if (error) {
                return (
                  <div key={marca} className="bg-neutral-900/40 border border-red-900/30 rounded-[2.5rem] p-6 opacity-60 backdrop-blur-sm">
                     <div className="flex justify-between items-center mb-4">
                        <span className="font-black italic text-neutral-500 text-xl">{marca}</span>
                        <AlertTriangle className="w-6 h-6 text-red-500/50" />
                     </div>
                     <div className="bg-red-500/10 p-3 rounded-xl border border-red-500/20">
                       <p className="text-[10px] font-bold text-red-400 uppercase tracking-widest leading-relaxed">{error}</p>
                     </div>
                  </div>
                );
              }

              if (ofertas && ofertas.length > 0) {
                const ofertasFiltradas = plazoSeleccionado !== null
                  ? ofertas.filter(o => Number(o.plazo) === plazoSeleccionado)
                  : ofertas;

                if (convenio === 'IMSS BIENESTAR' || convenio === 'GOB CDMX' || convenio === 'GEM' || convenio === 'SEP' || convenio === 'IEEPO') {
                  // Sub-agrupar por id_oferta para mostrar una tarjeta/tabla independiente por cada producto
                  const ofertasPorId: Record<string, Oferta[]> = {};
                  ofertasFiltradas.forEach(o => {
                    if (!ofertasPorId[o.id_oferta]) ofertasPorId[o.id_oferta] = [];
                    ofertasPorId[o.id_oferta].push(o);
                  });

                  const entries = Object.entries(ofertasPorId);
                  if (entries.length === 0) {
                    return (
                      <div key={marca} className="bg-gradient-to-br from-neutral-900 to-black border border-neutral-800 rounded-[2.5rem] p-6 shadow-2xl">
                        <div className="flex justify-between items-center mb-4">
                          <span className="font-black italic text-white text-2xl tracking-tight">{marca}</span>
                        </div>
                        <p className="text-xs font-bold text-neutral-500 uppercase tracking-widest py-6 text-center bg-black/30 rounded-2xl border border-neutral-800/60">
                          Sin ofertas disponibles en {plazoSeleccionado} Quincenas
                        </p>
                      </div>
                    );
                  }

                  return entries.map(([idOferta, ofertasSub]) => (
                    <div key={`${marca}-${idOferta}`} className="bg-gradient-to-br from-neutral-900 to-black border border-neutral-800 rounded-[2.5rem] p-6 shadow-2xl relative overflow-hidden group">
                      <div className="absolute inset-0 bg-indigo-500/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                      
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 relative z-10 border-b border-neutral-800/80 pb-4">
                         <div>
                            <span className="font-black italic text-white text-2xl tracking-tight">{marca}</span>
                            <span className="block text-[10px] font-black text-indigo-400 uppercase tracking-widest mt-1">PRODUCTO: {idOferta}</span>
                         </div>
                         <div className="bg-emerald-500/10 p-2 rounded-full border border-emerald-500/20 self-start sm:self-center">
                           <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                         </div>
                      </div>

                      <div className="space-y-3 relative z-10">
                        {ofertasSub.map((o, idx) => (
                          <div key={`${o.id_oferta}-${idx}`} className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col gap-3 hover:border-indigo-500/50 transition-colors">
                            <div className="flex justify-between items-center border-b border-neutral-800/50 pb-2">
                              <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">ID: {o.id_oferta}</span>
                              <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest bg-neutral-800 px-2 py-1 rounded">
                                Plazo: {o.plazo} Quincenas
                              </span>
                            </div>
                            
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <span className="block text-[9px] font-bold text-neutral-500 uppercase">Monto Bruto</span>
                                <span className="block text-lg font-black text-white">${Number(o.monto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                              </div>
                              <div className="text-right">
                                <span className="block text-[9px] font-bold text-neutral-500 uppercase">Neto Libre</span>
                                <span className="block text-lg font-black text-emerald-400">${(Number(o.monto) - totalSaldosFinal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-800/50">
                              <div className="text-center">
                                <span className="block text-[8px] font-bold text-neutral-500 uppercase">Tasa</span>
                                <span className="block text-sm font-bold text-neutral-300">{Number(o.tasa).toFixed(2)}%</span>
                              </div>
                              <div className="text-center border-x border-neutral-800/50">
                                <span className="block text-[8px] font-bold text-neutral-500 uppercase">CAT</span>
                                <span className="block text-sm font-bold text-neutral-300">{Number(o.cat_valor).toFixed(2)}%</span>
                              </div>
                              <div className="text-center">
                                <span className="block text-[8px] font-bold text-neutral-500 uppercase">Desc. Quincenal</span>
                                <span className="block text-sm font-bold text-indigo-400">${Number(o.descuento).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ));
                }

                // IMSS PENSIONADOS u otros convenios
                return (
                  <div key={marca} className="bg-gradient-to-br from-neutral-900 to-black border border-neutral-800 rounded-[2.5rem] p-6 shadow-2xl relative overflow-hidden group">
                    <div className="absolute inset-0 bg-indigo-500/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                    
                    <div className="flex justify-between items-center mb-6 relative z-10">
                       <span className="font-black italic text-white text-2xl tracking-tight">{marca}</span>
                       <div className="bg-emerald-500/10 p-2 rounded-full border border-emerald-500/20">
                         <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                       </div>
                    </div>

                    <div className="space-y-3 relative z-10">
                      {ofertasFiltradas.length === 0 ? (
                        <p className="text-xs font-bold text-neutral-500 uppercase tracking-widest py-8 text-center bg-black/30 rounded-2xl border border-neutral-800/60">
                          Sin ofertas disponibles en {plazoSeleccionado} Meses
                        </p>
                      ) : ofertasFiltradas.map((o, idx) => (
                        <div key={`${o.id_oferta}-${idx}`} className="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex flex-col gap-3 hover:border-indigo-500/50 transition-colors">
                          <div className="flex justify-between items-center border-b border-neutral-800/50 pb-2">
                            <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">ID: {o.id_oferta}</span>
                            <span className="text-[10px] font-black text-neutral-500 uppercase tracking-widest bg-neutral-800 px-2 py-1 rounded">
                              Plazo: {o.plazo} Meses
                            </span>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <span className="block text-[9px] font-bold text-neutral-500 uppercase">Monto Bruto</span>
                              <span className="block text-lg font-black text-white">${Number(o.monto).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                            <div className="text-right">
                              <span className="block text-[9px] font-bold text-neutral-500 uppercase">Neto Libre</span>
                              <span className="block text-lg font-black text-emerald-400">${(Number(o.monto) - totalSaldosFinal - (o.cobroSeguro || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                          </div>

                          {(o.cobroSeguro || 0) > 0 && (
                            <div className="flex justify-between items-center bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1.5">
                              <span className="text-[9px] font-black text-amber-400 uppercase tracking-wider">
                                Seguro ({o.tipoCobroSeguro === '12_MESES' ? '1er Año - 12 Meses' : 'Plazo Total 100%'})
                              </span>
                              <span className="text-xs font-black text-amber-300">
                                -${Number(o.cobroSeguro).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          )}

                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-800/50">
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-neutral-500 uppercase">Tasa</span>
                              <span className="block text-sm font-bold text-neutral-300">{Number(o.tasa).toFixed(2)}%</span>
                            </div>
                            <div className="text-center border-x border-neutral-800/50">
                              <span className="block text-[8px] font-bold text-neutral-500 uppercase">CAT</span>
                              <span className="block text-sm font-bold text-neutral-300">{Number(o.cat_valor).toFixed(2)}%</span>
                            </div>
                            <div className="text-center">
                              <span className="block text-[8px] font-bold text-neutral-500 uppercase">Descuento</span>
                              <span className="block text-sm font-bold text-indigo-400">${Number(o.descuento).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }

              return null; // Si no hay ofertas ni error explícito
            })}

            </div>
          </div>
        )}
      </div>
    </div>
  );
};
