import React, { useState, useMemo } from 'react';
import { Case, TimelineEvent } from '../types';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';

interface DirectorReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  allEvents: TimelineEvent[];
  cases: Case[];
  defaultReferenceDate: string; // YYYY-MM-DD
}

interface DayGroup {
  dateKey: string; // YYYY-MM-DD
  ddmm: string; // DD/MM
  ddmmyyyy: string; // DD/MM/YYYY
  summary: string;
}

interface DirectorReportRow {
  expedienteId: string;
  numero: string;
  empresa: string;
  cantMov: number;
  primerMov: string; // DD/MM/YYYY
  primerMovKey: string; // YYYY-MM-DD
  ultimoMov: string; // DD/MM/YYYY
  ultimoMovKey: string; // YYYY-MM-DD
  dayGroups: DayGroup[];
  historialTexto: string;
}

type SortOption = 'ultimo_desc' | 'primer_asc' | 'empresa_asc' | 'expediente_asc';

const getLocalDateParts = (isoOrDate?: string | null) => {
  if (!isoOrDate) return null;
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split('-');
    return {
      key: `${year}-${month}-${day}`,
      day,
      month,
      year,
      ddmm: `${day}/${month}`,
      ddmmyyyy: `${day}/${month}/${year}`,
    };
  }
  const dt = new Date(trimmed);
  if (isNaN(dt.getTime())) return null;
  const year = String(dt.getFullYear());
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return {
    key: `${year}-${month}-${day}`,
    day,
    month,
    year,
    ddmm: `${day}/${month}`,
    ddmmyyyy: `${day}/${month}/${year}`,
  };
};

const stripTrailingTimestamp = (raw: string): string => {
  let text = (raw || '').replace(/\s+/g, ' ').trim();
  text = text.replace(
    /\s*(?:el\s+)?\d{1,2}\/\d{1,2}\/\d{2,4}(?:[,\s]+(?:a\s+las\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|hs\.?))?)?\.?\s*$/i,
    ''
  );
  text = text.replace(/\s*\(\d{1,2}\/\d{1,2}\/\d{2,4}[^)]*\)\.?\s*$/i, '');
  text = text.replace(/\s*\[REQUERIMIENTO DE ANÁLISIS\]\s*/gi, ' ');
  text = text.replace(/\s*\[CERRADO POR SUBSANACIÓN\]\s*/gi, ' ');
  return text.replace(/\s+/g, ' ').replace(/\.+$/, '').trim();
};

const ensurePeriod = (s: string): string => {
  const clean = s.trim();
  if (!clean) return '';
  return /[.!?…]$/.test(clean) ? clean : `${clean}.`;
};

const formatMovementPhrase = (event: TimelineEvent, simplify: boolean): string => {
  const cleaned = stripTrailingTimestamp(event.texto || '');
  if (!cleaned) return '';
  if (!simplify) return ensurePeriod(cleaned);

  const tipo = (event.tipoAccion || '').trim();

  if (/^Carga manual inicial/i.test(cleaned)) {
    return 'Ingresó (carga manual inicial).';
  }

  const obsInitMatch = cleaned.match(/^Observaciones Iniciales:\s*(.+)$/i);
  if (obsInitMatch) {
    const val = obsInitMatch[1].trim();
    return val ? ensurePeriod(`Obs. iniciales: ${val}`) : '';
  }

  if (/^Tom[ée]\s+el\s+expediente\s+del\s+buz[óo]n/i.test(cleaned)) {
    return 'Tomado del buzón.';
  }

  const obsPlanillaMatch = cleaned.match(
    /^Se carg[óo]\s+PLANILLA CON OBSERVACIONES\s*\(N[º°]:\s*([^)]+)\)\.?\s*(?:Expediente a la espera de subsanaci[óo]n\.?)?\s*(?:Detalle:\s*(.*))?$/i
  );
  if (obsPlanillaMatch) {
    const nro = obsPlanillaMatch[1].trim();
    const detalle = (obsPlanillaMatch[2] || '').trim();
    const base = nro && nro !== 'S/N' ? `Planilla c/ observaciones N° ${nro}` : 'Planilla c/ observaciones';
    return ensurePeriod(detalle ? `${base}: ${detalle}` : base);
  }

  const okPlanillaMatch = cleaned.match(
    /^Se carg[óo]\s+PLANILLA SATISFACTORIA\s*\(N[º°]:\s*([^)]+)\)\.?\s*(?:Detalle:\s*(.*))?$/i
  );
  if (okPlanillaMatch) {
    const nro = okPlanillaMatch[1].trim();
    const detalle = (okPlanillaMatch[2] || '').replace(/\(Usuario notificado\)/i, '').trim();
    const base = nro && nro !== 'S/N' ? `Planilla satisfactoria N° ${nro}` : 'Planilla satisfactoria';
    return ensurePeriod(detalle ? `${base}: ${detalle}` : base);
  }

  const notifMatch = cleaned.match(/^Se notific[óo]\s+a\s+empresa\.?\s*(?:Comentario:\s*(.*))?$/i);
  if (notifMatch) {
    const detalle = (notifMatch[1] || '').trim();
    return ensurePeriod(detalle ? `Notificado: ${detalle}` : 'Notificado a la empresa');
  }

  const retornoMatch = cleaned.match(/^Retorno a oficina\s*\(Ingreso de expediente\)\.?\s*(.*)$/i);
  if (retornoMatch) {
    const detalle = (retornoMatch[1] || '').trim();
    return ensurePeriod(detalle ? `Volvió a Planes: ${detalle}` : 'Volvió a Planes');
  }

  const encuestaMatch = cleaned.match(/^Se envi[óo]\s+ENCUESTA\.?\s*(?:A la espera de respuesta\.?)?\s*(?:Detalle:\s*(.*))?$/i);
  if (encuestaMatch) {
    const detalle = (encuestaMatch[1] || '').trim();
    return ensurePeriod(detalle ? `Encuesta de satisfacción enviada (${detalle})` : 'Encuesta de satisfacción enviada');
  }

  if (/^Edici[óo]n administrativa de datos generales/i.test(cleaned)) {
    return 'Edición administrativa de datos.';
  }
  const edicionObsMatch = cleaned.match(/^Edici[óo]n administrativa\.?\s*Observaciones:\s*(.*)$/i);
  if (edicionObsMatch) {
    const obs = (edicionObsMatch[1] || '').trim();
    return ensurePeriod(obs ? `Edición administrativa: ${obs}` : 'Edición administrativa de datos');
  }

  const paseMatch = cleaned.match(/^PASE EXTERNO a:\s*([^.]+)\.?\s*(?:Motivo:\s*(.*))?$/i);
  if (paseMatch) {
    const destino = paseMatch[1].trim();
    const motivo = (paseMatch[2] || '').trim();
    return ensurePeriod(motivo ? `Pase externo a ${destino}: ${motivo}` : `Pase externo a ${destino}`);
  }

  const guardaMatch = cleaned.match(/^Enviado a GUARDA TEMPORAL\.?\s*(?:Motivo:\s*(.*))?$/i);
  if (guardaMatch) {
    const motivo = (guardaMatch[1] || '').trim();
    return ensurePeriod(motivo ? `Enviado a guarda temporal: ${motivo}` : 'Enviado a guarda temporal');
  }

  const dispoMatch = cleaned.match(/^Se emiti[óo]\s+nueva\s+DISPOSICI[ÓO]N:\s*([^.]+)\.?\s*(?:Vencimiento:\s*(.*))?$/i);
  if (dispoMatch) {
    const nro = dispoMatch[1].trim();
    const vto = (dispoMatch[2] || '').trim();
    return ensurePeriod(vto ? `Disposición emitida N° ${nro} (vto. ${vto})` : `Disposición emitida N° ${nro}`);
  }

  const concMatch = cleaned.match(/^Se gener[óo]\s+RESULTADO DE CONCLUSIONES\.?\s*(?:Enviado a FIRMA del Jefe\.?)?\s*(?:Detalle:\s*(.*))?$/i);
  if (concMatch) {
    const det = (concMatch[1] || '').trim();
    return ensurePeriod(det ? `Resultado de conclusiones (a firma): ${det}` : 'Resultado de conclusiones enviado a firma');
  }

  const elevMatch = cleaned.match(/^INFORME DE ELEVACI[ÓO]N generado\.?\s*(?:Detalle:\s*(.*))?$/i);
  if (elevMatch) {
    const det = (elevMatch[1] || '').trim();
    return ensurePeriod(det ? `Informe de elevación: ${det}` : 'Informe de elevación generado');
  }

  const firmaMatch = cleaned.match(/^Enviado a FIRMA \/ VISADO\s*\(General\)\.?\s*(?:Documento:\s*(.*))?$/i);
  if (firmaMatch) {
    const det = (firmaMatch[1] || '').trim();
    return ensurePeriod(det ? `Enviado a firma/visado: ${det}` : 'Enviado a firma/visado');
  }

  const reasigMatch = cleaned.match(/^Reasignado por Jefatura a:\s*(.+)$/i);
  if (reasigMatch) {
    return ensurePeriod(`Reasignado a ${reasigMatch[1].trim()}`);
  }

  if (tipo === 'Inspección') {
    const inspResMatch = cleaned.match(/:\s*(APROBADO|CON PENDIENTES|RECHAZADO|OBSERVADO|PENDIENTE|SATISFACTORIO|NO SATISFACTORIO)/i);
    if (inspResMatch) {
      return `Auditoría registrada: ${inspResMatch[1].toUpperCase()}.`;
    }
    return ensurePeriod(`Auditoría registrada: ${cleaned}`);
  }

  const cargaInspMatch = cleaned.match(/^Se carg[óo]\s+INSPECCI[ÓO]N\.?\s*(?:Detalle:\s*(.*))?$/i);
  if (cargaInspMatch) {
    const det = (cargaInspMatch[1] || '').trim();
    return ensurePeriod(det ? `Inspección cargada: ${det}` : 'Inspección cargada');
  }

  const pendMatch = cleaned.match(/^\[PENDIENTE\]:\s*(.+)$/i);
  if (pendMatch) {
    return ensurePeriod(`Pendiente: ${pendMatch[1].trim()}`);
  }

  const genMatch = cleaned.match(/^Movimiento registrado:\s*(.+)$/i);
  if (genMatch) {
    return ensurePeriod(genMatch[1].trim());
  }

  return ensurePeriod(cleaned);
};

export const DirectorReportModal: React.FC<DirectorReportModalProps> = ({
  isOpen,
  onClose,
  allEvents,
  cases,
  defaultReferenceDate,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('ultimo_desc');
  const [simplifyText, setSimplifyText] = useState(true);
  const [isExporting, setIsExporting] = useState<'excel' | 'pdf' | null>(null);

  // Fecha de emisión (foto del día de hoy / fecha seleccionada)
  const todayParts = useMemo(() => {
    const ref = defaultReferenceDate || new Date().toISOString().split('T')[0];
    return getLocalDateParts(ref);
  }, [defaultReferenceDate]);

  // Todos los expedientes actualmente EN LA OFICINA (Buzón Grupal + todos los usuarios, sin Pases Externos ni Guarda)
  const officeStats = useMemo(() => {
    const activeCases = cases.filter(c => c.instancia !== 'guarda' && c.instancia !== 'pase');
    const enBuzon = activeCases.filter(c => c.asignadoA === 'buzon').length;
    const enUsuarios = activeCases.length - enBuzon;
    return { activeCases, enBuzon, enUsuarios };
  }, [cases]);

  // Construir filas para cada expediente activo en la oficina con su historial movimiento por movimiento
  const reportRows = useMemo<DirectorReportRow[]>(() => {
    // Agrupar todos los movimientos por expedienteId
    const eventsByCase = new Map<string, TimelineEvent[]>();
    for (const ev of allEvents) {
      if (!ev.expedienteId) continue;
      const list = eventsByCase.get(ev.expedienteId) || [];
      list.push(ev);
      eventsByCase.set(ev.expedienteId, list);
    }

    const rows: DirectorReportRow[] = officeStats.activeCases.map((exp) => {
      const expEvents = (eventsByCase.get(exp.id) || []).slice().sort((a, b) =>
        (a.fecha || '').localeCompare(b.fecha || '')
      );

      // Agrupar movimientos por día (cada línea del historial es un día: DD/MM — movimiento)
      const byDay = new Map<string, { parts: NonNullable<ReturnType<typeof getLocalDateParts>>; phrases: string[] }>();

      for (const ev of expEvents) {
        const parts = getLocalDateParts(ev.fecha);
        if (!parts) continue;
        const phrase = formatMovementPhrase(ev, simplifyText);
        if (!phrase) continue;

        let group = byDay.get(parts.key);
        if (!group) {
          group = { parts, phrases: [] };
          byDay.set(parts.key, group);
        }
        if (group.phrases[group.phrases.length - 1] !== phrase) {
          group.phrases.push(phrase);
        }
      }

      const dayGroups: DayGroup[] = Array.from(byDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, g]) => ({
          dateKey: g.parts.key,
          ddmm: g.parts.ddmm,
          ddmmyyyy: g.parts.ddmmyyyy,
          summary: g.phrases.join(' '),
        }));

      const creadoParts = getLocalDateParts(exp.creadoEn);
      const modifParts = getLocalDateParts(exp.ultimaModificacion) || creadoParts;

      // Si el expediente aún no tiene movimientos en la colección 'movimientos', mostrar ingreso base
      const finalDayGroups: DayGroup[] =
        dayGroups.length > 0
          ? dayGroups
          : creadoParts
          ? [
              {
                dateKey: creadoParts.key,
                ddmm: creadoParts.ddmm,
                ddmmyyyy: creadoParts.ddmmyyyy,
                summary: exp.observaciones
                  ? ensurePeriod(`Ingresó. Obs.: ${exp.observaciones}`)
                  : 'Ingresó en oficina (sin movimientos registrados).',
              },
            ]
          : [];

      const primerMov =
        dayGroups.length > 0
          ? dayGroups[0].ddmmyyyy
          : creadoParts?.ddmmyyyy || '-';
      const primerMovKey =
        dayGroups.length > 0
          ? dayGroups[0].dateKey
          : creadoParts?.key || '';

      const ultimoMov =
        dayGroups.length > 0
          ? dayGroups[dayGroups.length - 1].ddmmyyyy
          : modifParts?.ddmmyyyy || '-';
      const ultimoMovKey =
        dayGroups.length > 0
          ? dayGroups[dayGroups.length - 1].dateKey
          : modifParts?.key || '';

      const historialTexto =
        finalDayGroups.length > 0
          ? finalDayGroups.map(d => `${d.ddmm} — ${d.summary}`).join('\n')
          : 'Sin movimientos registrados.';

      return {
        expedienteId: exp.id,
        numero: (exp.numero || 'S/D').toUpperCase(),
        empresa: (exp.empresa || 'EMPRESA DESCONOCIDA').toUpperCase(),
        cantMov: dayGroups.length,
        primerMov,
        primerMovKey,
        ultimoMov,
        ultimoMovKey,
        dayGroups: finalDayGroups,
        historialTexto,
      };
    });

    const needle = searchTerm.trim().toLowerCase();
    const filtered = needle
      ? rows.filter(
          r =>
            r.numero.toLowerCase().includes(needle) ||
            r.empresa.toLowerCase().includes(needle) ||
            r.historialTexto.toLowerCase().includes(needle)
        )
      : rows;

    filtered.sort((a, b) => {
      if (sortBy === 'ultimo_desc') {
        return b.ultimoMovKey.localeCompare(a.ultimoMovKey) || a.empresa.localeCompare(b.empresa);
      }
      if (sortBy === 'primer_asc') {
        return a.primerMovKey.localeCompare(b.primerMovKey) || a.empresa.localeCompare(b.empresa);
      }
      if (sortBy === 'empresa_asc') {
        return a.empresa.localeCompare(b.empresa) || a.numero.localeCompare(b.numero);
      }
      return a.numero.localeCompare(b.numero);
    });

    return filtered;
  }, [officeStats.activeCases, allEvents, searchTerm, sortBy, simplifyText]);

  const dateLabel = todayParts?.ddmmyyyy || new Date().toLocaleDateString('es-AR');
  const fileDateSlug = todayParts?.key || new Date().toISOString().split('T')[0];
  const bannerTitle = `CONTROL DE EXPEDIENTES EN OFICINA AL ${dateLabel} — AGRUPADO POR EXPEDIENTE`;
  const totalMovimientos = useMemo(() => reportRows.reduce((acc, r) => acc + r.cantMov, 0), [reportRows]);
  const subtitleText = `${reportRows.length} expedientes en oficina (${officeStats.enBuzon} en buzón grupal · ${officeStats.enUsuarios} asignados) · ${totalMovimientos} movimientos. Cada línea del historial es un día: fecha — movimiento.`;

  // --- EXPORTAR A EXCEL (.xlsx) ---
  const handleExportExcel = async () => {
    if (reportRows.length === 0) return;
    setIsExporting('excel');
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'DPAM - División Planes';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Expedientes en Oficina', {
        views: [{ state: 'frozen', ySplit: 3 }],
        pageSetup: {
          orientation: 'landscape',
          paperSize: 9, // A4
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          horizontalCentered: true,
          margins: {
            left: 0.35,
            right: 0.35,
            top: 0.4,
            bottom: 0.4,
            header: 0.2,
            footer: 0.2,
          },
          printTitlesRow: '3:3',
        },
      });

      sheet.columns = [
        { key: 'numero', width: 32 },
        { key: 'empresa', width: 32 },
        { key: 'cantMov', width: 11 },
        { key: 'primerMov', width: 13 },
        { key: 'ultimoMov', width: 13 },
        { key: 'historial', width: 96 },
      ];

      // Fila 1: Banner azul marino
      sheet.mergeCells('A1:F1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = bannerTitle;
      titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      sheet.getRow(1).height = 24;

      // Fila 2: Subtítulo cursiva
      sheet.mergeCells('A2:F2');
      const subCell = sheet.getCell('A2');
      subCell.value = subtitleText;
      subCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF555555' } };
      subCell.alignment = { horizontal: 'left', vertical: 'middle' };
      sheet.getRow(2).height = 18;

      // Fila 3: Encabezados
      const headers = [
        'EXPEDIENTE',
        'EMPRESA',
        'CANT. MOV.',
        'PRIMER MOV.',
        'ÚLTIMO MOV.',
        'HISTORIAL (MOVIMIENTO POR MOVIMIENTO)',
      ];
      const headerRow = sheet.getRow(3);
      headerRow.height = 21;
      headers.forEach((text, i) => {
        const cell = headerRow.getCell(i + 1);
        cell.value = text;
        cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1A1A1A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9DEE5' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          bottom: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          left: { style: 'thin', color: { argb: 'FFA3ADB8' } },
          right: { style: 'thin', color: { argb: 'FFA3ADB8' } },
        };
      });

      const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        bottom: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        left: { style: 'thin', color: { argb: 'FFB8C0CC' } },
        right: { style: 'thin', color: { argb: 'FFB8C0CC' } },
      };

      reportRows.forEach((row) => {
        const richTextRuns: ExcelJS.RichText[] = [];
        if (row.dayGroups.length > 0) {
          row.dayGroups.forEach((dg, idx) => {
            const prefix = idx > 0 ? `\n${dg.ddmm} — ` : `${dg.ddmm} — `;
            richTextRuns.push({
              text: prefix,
              font: { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF111827' } },
            });
            richTextRuns.push({
              text: dg.summary,
              font: { name: 'Calibri', size: 8.5, bold: false, color: { argb: 'FF111827' } },
            });
          });
        } else {
          richTextRuns.push({
            text: row.historialTexto,
            font: { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FF6B7280' } },
          });
        }

        const excelRow = sheet.addRow([
          row.numero,
          row.empresa,
          row.cantMov,
          row.primerMov,
          row.ultimoMov,
          { richText: richTextRuns },
        ]);

        const empresaLines = Math.max(1, Math.ceil(row.empresa.length / 30));
        const histLines =
          row.dayGroups.length > 0
            ? row.dayGroups.reduce((sum, dg) => {
                const lineLen = dg.ddmm.length + 3 + dg.summary.length;
                return sum + Math.max(1, Math.ceil(lineLen / 95));
              }, 0)
            : 1;
        const maxLines = Math.max(empresaLines, histLines, 1);
        excelRow.height = Math.max(18, maxLines * 12.5 + 5);

        excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = thinBorder;
          if (colNumber <= 5) {
            cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF111827' } };
          }
          if (colNumber === 3 || colNumber === 4 || colNumber === 5) {
            cell.alignment = { horizontal: 'center', vertical: 'top', wrapText: true };
          } else {
            cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
          }
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Control_de_expedientes_en_oficina_${fileDateSlug}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error exportando Excel de expedientes en oficina:', err);
    } finally {
      setIsExporting(null);
    }
  };

  // --- EXPORTAR A PDF (.pdf) ---
  const handleExportPdf = () => {
    if (reportRows.length === 0) return;
    setIsExporting('pdf');
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const marginX = 10;
      const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
      const usableWidth = pageWidth - marginX * 2; // 277mm

      const bannerY = 10;
      const bannerH = 8.5;
      doc.setFillColor(27, 54, 93);
      doc.rect(marginX, bannerY, usableWidth, bannerH, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(bannerTitle, pageWidth / 2, bannerY + 5.7, { align: 'center' });

      doc.setTextColor(85, 85, 85);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.text(subtitleText, marginX, bannerY + bannerH + 4.2);

      const tableBody = reportRows.map(r => [
        r.numero,
        r.empresa,
        String(r.cantMov),
        r.primerMov,
        r.ultimoMov,
        r.historialTexto,
      ]);

      autoTable(doc, {
        startY: bannerY + bannerH + 6.5,
        margin: { top: 12, left: marginX, right: marginX, bottom: 10 },
        tableWidth: usableWidth,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        theme: 'grid',
        head: [[
          'EXPEDIENTE',
          'EMPRESA',
          'CANT. MOV.',
          'PRIMER MOV.',
          'ÚLTIMO MOV.',
          'HISTORIAL (MOVIMIENTO POR MOVIMIENTO)',
        ]],
        body: tableBody,
        styles: {
          font: 'helvetica',
          fontSize: 7,
          textColor: [20, 20, 20],
          lineColor: [165, 174, 186],
          lineWidth: 0.2,
          cellPadding: { top: 1.4, right: 1.6, bottom: 1.4, left: 1.6 },
          valign: 'top',
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: [217, 222, 229],
          textColor: [20, 20, 20],
          fontStyle: 'bold',
          halign: 'center',
          valign: 'middle',
          fontSize: 7.1,
          minCellHeight: 6.5,
        },
        columnStyles: {
          0: { cellWidth: 44, fontStyle: 'bold', halign: 'left' },
          1: { cellWidth: 42, fontStyle: 'bold', halign: 'left' },
          2: { cellWidth: 15, fontStyle: 'bold', halign: 'center' },
          3: { cellWidth: 19, fontStyle: 'bold', halign: 'center' },
          4: { cellWidth: 19, fontStyle: 'bold', halign: 'center' },
          5: { cellWidth: 138, fontStyle: 'normal', halign: 'left' },
        },
      });

      doc.save(`Control_de_expedientes_en_oficina_${fileDateSlug}.pdf`);
    } catch (err) {
      console.error('Error exportando PDF de expedientes en oficina:', err);
    } finally {
      setIsExporting(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 print:hidden">
      <div className="bg-white dark:bg-slate-900 w-full max-w-6xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
        
        {/* Header del Modal */}
        <div className="px-6 py-4 bg-[#1B365D] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-2xl text-sky-200">inventory_2</span>
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider">Expedientes en Oficina — Planilla Dirección</h3>
              <p className="text-[11px] text-sky-200/90 font-medium">
                Total de expedientes activos entre usuarios y buzón grupal (sin pases externos ni guarda)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="size-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            title="Cerrar"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </div>

        {/* Barra de Controles */}
        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 bg-white dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-black uppercase text-slate-400">En Oficina:</span>
              <span className="text-sm font-black text-[#1B365D] dark:text-sky-300">{officeStats.activeCases.length}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              ({officeStats.enBuzon} en Buzón Grupal · {officeStats.enUsuarios} en Usuarios)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <span className="material-symbols-outlined text-slate-400 text-[16px] absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                placeholder="Buscar expediente o empresa..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500 w-56"
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="ultimo_desc">Orden: Último mov.</option>
              <option value="primer_asc">Orden: Más antiguos primero</option>
              <option value="empresa_asc">Orden: Empresa (A-Z)</option>
              <option value="expediente_asc">Orden: Expediente</option>
            </select>

            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simplifyText}
                onChange={(e) => setSimplifyText(e.target.checked)}
                className="rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
              />
              Texto resumido
            </label>
          </div>
        </div>

        {/* Vista Previa con el diseño exacto de la Planilla */}
        <div className="flex-1 overflow-auto p-6 bg-slate-100 dark:bg-slate-950">
          <div className="bg-white text-slate-900 shadow-md border border-slate-200 rounded-sm p-5 min-w-[920px]">
            <div className="bg-[#1B365D] text-white text-center font-bold text-xs tracking-wide py-2 px-4 uppercase">
              {bannerTitle}
            </div>
            <div className="text-[11px] italic text-slate-600 py-1.5">
              {subtitleText}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <colgroup>
                  <col className="w-[17%]" />
                  <col className="w-[16%]" />
                  <col className="w-[6%]" />
                  <col className="w-[8%]" />
                  <col className="w-[8%]" />
                  <col className="w-[45%]" />
                </colgroup>
                <thead>
                  <tr className="bg-[#D9DEE5] text-slate-900">
                    <th className="border border-slate-400 px-2 py-1.5 font-bold text-center uppercase">EXPEDIENTE</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold text-center uppercase">EMPRESA</th>
                    <th className="border border-slate-400 px-1.5 py-1.5 font-bold text-center uppercase">CANT. MOV.</th>
                    <th className="border border-slate-400 px-1.5 py-1.5 font-bold text-center uppercase">PRIMER MOV.</th>
                    <th className="border border-slate-400 px-1.5 py-1.5 font-bold text-center uppercase">ÚLTIMO MOV.</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold text-center uppercase">HISTORIAL (MOVIMIENTO POR MOVIMIENTO)</th>
                  </tr>
                </thead>
                <tbody>
                  {reportRows.length > 0 ? (
                    reportRows.map((row) => (
                      <tr key={row.expedienteId} className="hover:bg-slate-50/80">
                        <td className="border border-slate-400 px-2 py-1.5 font-bold align-top break-words">
                          {row.numero}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 font-bold align-top break-words">
                          {row.empresa}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1.5 font-bold text-center align-top">
                          {row.cantMov}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1.5 font-bold text-center align-top whitespace-nowrap">
                          {row.primerMov}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1.5 font-bold text-center align-top whitespace-nowrap">
                          {row.ultimoMov}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 align-top leading-snug">
                          {row.dayGroups.length > 0 ? (
                            row.dayGroups.map((dg) => (
                              <div key={dg.dateKey} className="mb-0.5 last:mb-0">
                                <span className="font-bold">{dg.ddmm} — </span>
                                <span>{dg.summary}</span>
                              </div>
                            ))
                          ) : (
                            <span className="italic text-slate-400">Sin movimientos registrados.</span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="border border-slate-400 py-12 text-center text-slate-400 italic">
                        No hay expedientes activos en la oficina.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span className="font-black text-slate-800 dark:text-white">{reportRows.length}</span> expedientes en oficina ·{' '}
            <span className="font-black text-slate-800 dark:text-white">{totalMovimientos}</span> movimientos listos para exportar
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cerrar
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={reportRows.length === 0 || isExporting !== null}
              className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center gap-2 shadow-md transition-all active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isExporting === 'excel' ? 'sync' : 'table_chart'}
              </span>
              {isExporting === 'excel' ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={reportRows.length === 0 || isExporting !== null}
              className="px-5 py-2.5 rounded-lg bg-[#1B365D] hover:bg-[#142947] disabled:opacity-50 text-white text-xs font-black uppercase flex items-center gap-2 shadow-md transition-all active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">
                {isExporting === 'pdf' ? 'sync' : 'picture_as_pdf'}
              </span>
              {isExporting === 'pdf' ? 'Generando PDF...' : 'Exportar PDF (.pdf)'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
