import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { format, parseISO } from 'date-fns';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { toast } from 'sonner';
import type { MonthlyInvoice, Payment, BusinessSettings, DailyEntry } from '@/types/database';
import { fetchCustomerHistory } from '@/services/api';
import { formatCurrency } from './calculations';

async function saveFileOnAndroid(
  fileNameWithExt: string,
  base64Data: string,
  label: string
) {
  const relativePath = `MahaAmritham/${fileNameWithExt}`;
  try {
    await Filesystem.writeFile({
      path: relativePath,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });
    toast.success(`${label} saved to Documents/${relativePath}`);
    return;
  } catch {
    // Fallback for older Android versions without public Documents write access
  }

  try {
    await Filesystem.writeFile({
      path: relativePath,
      data: base64Data,
      directory: Directory.External,
      recursive: true,
    });
    toast.success(`${label} saved to app folder (${relativePath})`);
  } catch {
    await Filesystem.writeFile({
      path: fileNameWithExt,
      data: base64Data,
      directory: Directory.Data,
      recursive: true,
    });
    toast.success(`${label} saved (${fileNameWithExt})`);
  }
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function exportToCSV(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = row[h] ?? '';
          const str = String(val).replace(/"/g, '""');
          return `"${str}"`;
        })
        .join(',')
    ),
  ];
  const csvText = csvLines.join('\n');

  if (Capacitor.isNativePlatform()) {
    await saveFileOnAndroid(`${filename}.csv`, utf8ToBase64(csvText), filename);
    return;
  }

  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportToExcel(
  filename: string,
  sheetName: string,
  rows: Record<string, unknown>[]
) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));

  if (Capacitor.isNativePlatform()) {
    const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' }) as string;
    await saveFileOnAndroid(`${filename}.xlsx`, base64, sheetName);
    return;
  }

  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

async function finalizePDF(doc: jsPDF, filename: string, title: string) {
  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    await saveFileOnAndroid(`${filename}.pdf`, base64, title);
    return;
  }
  doc.save(`${filename}.pdf`);
}

export async function exportTableToPDF(
  filename: string,
  title: string,
  subtitle: string,
  columns: string[],
  rows: (string | number)[][]
) {
  const doc = new jsPDF();
  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Maha Amritham', 14, 11);
  doc.setFontSize(9);
  doc.text('Nutritious Veg Meals for Our Elders', 14, 17);

  doc.setTextColor(41, 45, 41);
  doc.setFontSize(13);
  doc.text(title, 14, 34);
  doc.setFontSize(9);
  doc.setTextColor(119, 119, 119);
  doc.text(subtitle, 14, 40);

  autoTable(doc, {
    startY: 46,
    head: [columns],
    body: rows,
    headStyles: { fillColor: [23, 77, 56], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 243, 233] },
    styles: { fontSize: 9, cellPadding: 3 },
  });

  await finalizePDF(doc, filename, title);
}

export interface InvoicePDFOptions {
  dailyEntries?: DailyEntry[];
  payments?: Payment[];
}

function normalizeWhatsAppPhone(rawPhone?: string | null): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

async function resolveInvoiceHistory(
  invoice: MonthlyInvoice,
  options?: InvoicePDFOptions
): Promise<{ entries: DailyEntry[]; payments: Payment[] }> {
  let entries = options?.dailyEntries;
  let payments = options?.payments;

  if (!entries || !payments) {
    try {
      const history = await fetchCustomerHistory(invoice.customer_id);
      if (!entries) entries = history.entries;
      if (!payments) payments = history.payments;
    } catch {
      entries = entries || [];
      payments = payments || [];
    }
  }

  const mealOrder: Record<string, number> = {
    breakfast: 0,
    lunch: 1,
    dinner: 2,
  };

  const periodEntries = (entries || [])
    .filter(
      (e) =>
        e.status !== 'cancelled' &&
        e.entry_date >= invoice.period_start &&
        e.entry_date <= invoice.period_end &&
        Number(e.total_amount) > 0
    )
    .sort((a, b) => {
      const dateDiff = a.entry_date.localeCompare(b.entry_date);
      if (dateDiff !== 0) return dateDiff;
      return (mealOrder[a.meal_timing] ?? 99) - (mealOrder[b.meal_timing] ?? 99);
    });

  const periodPayments = (payments || [])
    .filter(
      (p) =>
        p.status !== 'reversed' &&
        p.payment_date >= invoice.period_start &&
        p.payment_date <= invoice.period_end
    )
    .sort((a, b) => a.payment_date.localeCompare(b.payment_date));

  return { entries: periodEntries, payments: periodPayments };
}

interface LoadedImage {
  dataUrl: string;
  width: number;
  height: number;
}

function loadImageElement(src: string): Promise<LoadedImage | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/png'), width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadLogoImage(logoUrl?: string | null): Promise<LoadedImage | null> {
  if (logoUrl) {
    const custom = await loadImageElement(logoUrl);
    if (custom) return custom;
  }
  return loadImageElement('/logo.png');
}

function drawSectionTitle(doc: jsPDF, title: string, y: number) {
  doc.setFillColor(23, 77, 56);
  doc.roundedRect(14, y - 3.6, 2.2, 4.6, 0.8, 0.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(23, 77, 56);
  doc.text(title, 18.5, y);
  doc.setFont('helvetica', 'normal');
}

async function buildInvoicePDFDoc(
  invoice: MonthlyInvoice,
  settings?: BusinessSettings | null,
  options?: InvoicePDFOptions
): Promise<jsPDF> {
  const [{ entries: periodEntries, payments: periodPayments }, logo] = await Promise.all([
    resolveInvoiceHistory(invoice, options),
    loadLogoImage(settings?.logo_url),
  ]);

  const doc = new jsPDF();
  const brandName = settings?.business_name || 'Maha Amritham';
  const tagline = settings?.tagline || 'Nutritious Veg Meals for Our Elders';
  const pdfCurrency = (val: number) => formatCurrency(val, 'Rs. ');

  // Top Brand Header Banner
  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 34, 'F');
  // Warm Gold Accent Strip
  doc.setFillColor(201, 154, 59);
  doc.rect(0, 34, 210, 1.5, 'F');

  let textStartX = 14;
  if (logo) {
    const boxSize = 23;
    const boxX = 14;
    const boxY = 5.5;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(boxX, boxY, boxSize, boxSize, 3, 3, 'F');

    const pad = 1.8;
    const maxW = boxSize - pad * 2;
    const maxH = boxSize - pad * 2;
    const ratio = Math.min(maxW / logo.width, maxH / logo.height);
    const drawW = logo.width * ratio;
    const drawH = logo.height * ratio;
    const drawX = boxX + (boxSize - drawW) / 2;
    const drawY = boxY + (boxSize - drawH) / 2;
    doc.addImage(logo.dataUrl, 'PNG', drawX, drawY, drawW, drawH);
    textStartX = boxX + boxSize + 5;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(brandName, textStartX, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(224, 236, 228);
  doc.text(tagline, textStartX, 21.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(238, 204, 128);
  doc.text('MONTHLY INVOICE', 196, 11.5, { align: 'right' });
  doc.setFontSize(12.5);
  doc.setTextColor(255, 255, 255);
  doc.text(invoice.invoice_number, 196, 18.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(224, 236, 228);
  doc.text(`Issued: ${format(new Date(invoice.generated_at), 'dd MMM yyyy')}`, 196, 24.5, {
    align: 'right',
  });

  // Bill To & Billing Metadata Card (No phone or address)
  doc.setFillColor(248, 243, 233);
  doc.setDrawColor(226, 218, 203);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, 41, 182, 22, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(96, 114, 102);
  doc.text('BILLED TO', 19, 47.5);
  doc.setFontSize(12);
  doc.setTextColor(33, 38, 34);
  doc.text(invoice.customers?.full_name || 'Customer', 19, 55);

  const monthLabel = format(new Date(invoice.billing_year, invoice.billing_month - 1, 1), 'MMMM yyyy');
  const periodLabel = `${format(parseISO(invoice.period_start), 'dd MMM yyyy')} - ${format(parseISO(invoice.period_end), 'dd MMM yyyy')}`;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(96, 114, 102);
  doc.text('BILLING PERIOD', 191, 47.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(41, 45, 41);
  doc.text(`${monthLabel}  (${periodLabel})`, 191, 53.5, { align: 'right' });

  // Status Pill
  const statusUpper = invoice.status.toUpperCase();
  const statusColors: Record<string, { bg: [number, number, number]; fg: [number, number, number] }> = {
    PAID: { bg: [215, 240, 226], fg: [20, 96, 62] },
    PARTIAL: { bg: [252, 236, 204], fg: [148, 92, 12] },
    PENDING: { bg: [248, 224, 224], fg: [158, 42, 42] },
    OVERDUE: { bg: [248, 224, 224], fg: [158, 42, 42] },
  };
  const pillStyle = statusColors[statusUpper] || { bg: [232, 234, 232], fg: [60, 65, 60] };
  const pillW = Math.max(20, doc.getTextWidth(statusUpper) + 7);
  doc.setFillColor(...pillStyle.bg);
  doc.roundedRect(191 - pillW, 56, pillW, 5.2, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...pillStyle.fg);
  doc.text(statusUpper, 191 - pillW / 2, 59.6, { align: 'center' });
  doc.setFont('helvetica', 'normal');

  // At-a-Glance Summary Strip
  const remaining = Number(invoice.remaining_balance);
  const kpiCards: Array<{
    label: string;
    value: string;
    highlight?: boolean;
    accentColor?: [number, number, number];
  }> = [
    { label: 'CURRENT CHARGES', value: pdfCurrency(invoice.current_charges) },
    { label: 'PREVIOUS BALANCE', value: pdfCurrency(invoice.previous_balance) },
    { label: 'PAYMENTS ALLOCATED', value: pdfCurrency(invoice.payments_allocated) },
    {
      label: remaining < 0 ? 'ADVANCE CREDIT' : 'BALANCE DUE',
      value: pdfCurrency(Math.abs(remaining)),
      highlight: true,
      accentColor: remaining <= 0 ? [23, 77, 56] : [168, 56, 42],
    },
  ];

  const cardGap = 3;
  const cardW = (182 - cardGap * 3) / 4;
  kpiCards.forEach((card, idx) => {
    const cx = 14 + idx * (cardW + cardGap);
    const cy = 67.5;
    if (card.highlight) {
      doc.setFillColor(238, 245, 240);
      doc.setDrawColor(190, 214, 199);
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(228, 224, 216);
    }
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, cy, cardW, 15.5, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(106, 114, 108);
    doc.text(card.label, cx + 3.5, cy + 5.5);

    doc.setFontSize(10.5);
    if (card.accentColor) {
      doc.setTextColor(...card.accentColor);
    } else {
      doc.setTextColor(33, 38, 34);
    }
    doc.text(card.value, cx + 3.5, cy + 12.2);
  });
  doc.setFont('helvetica', 'normal');

  // 1. Itemized Monthly Summary (Deduplicated across meals, alphabetical)
  drawSectionTitle(doc, 'Itemized Meal Summary', 92);

  const groupedItems = new Map<
    string,
    { food_name: string; quantity: number; unit_price: number; amount: number }
  >();
  for (const item of invoice.invoice_items || []) {
    const key = `${item.food_item_id || item.food_name.trim().toLowerCase()}__${Number(item.unit_price).toFixed(2)}`;
    const existing = groupedItems.get(key);
    if (existing) {
      existing.quantity += Number(item.quantity);
      existing.amount += Number(item.amount);
    } else {
      groupedItems.set(key, {
        food_name: item.food_name,
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
        amount: Number(item.amount),
      });
    }
  }

  const formatQty = (qty: number) =>
    Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/\.?0+$/, '');

  const itemRows = Array.from(groupedItems.values())
    .sort((a, b) => a.food_name.localeCompare(b.food_name, undefined, { sensitivity: 'base' }))
    .map((item) => [
      item.food_name,
      formatQty(item.quantity),
      pdfCurrency(item.unit_price),
      pdfCurrency(item.amount),
    ]);

  autoTable(doc, {
    startY: 95,
    head: [['Food Item', 'Qty', 'Unit Price', 'Amount']],
    body: itemRows.length
      ? itemRows
      : [['Monthly Meal Charges', '-', '-', pdfCurrency(invoice.current_charges)]],
    headStyles: {
      fillColor: [23, 77, 56],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 3,
    },
    alternateRowStyles: { fillColor: [250, 247, 240] },
    styles: {
      fontSize: 8.8,
      cellPadding: 2.8,
      lineColor: [230, 224, 212],
      lineWidth: 0.2,
      textColor: [41, 45, 41],
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });

  let currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;

  // 2. Daily Meal History (Date-wise Food Details)
  if (currentY > 245) {
    doc.addPage();
    currentY = 18;
  }
  drawSectionTitle(doc, 'Monthly Food Delivery History', currentY);

  const mealHistoryRows = periodEntries.map((entry) => {
    const dishes = (entry.daily_entry_items || [])
      .filter((i) => Number(i.quantity) > 0)
      .map((i) => `${i.food_name_snapshot} x ${i.quantity}`)
      .join(', ');
    return [
      format(parseISO(entry.entry_date), 'dd MMM yyyy'),
      entry.meal_timing.toUpperCase(),
      dishes || '-',
      pdfCurrency(entry.total_amount),
    ];
  });

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Date', 'Meal', 'Dishes & Quantity', 'Amount']],
    body: mealHistoryRows.length
      ? mealHistoryRows
      : [['-', '-', 'No daily meal entries recorded in this period', '-']],
    headStyles: {
      fillColor: [23, 77, 56],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 2.8,
    },
    alternateRowStyles: { fillColor: [250, 247, 240] },
    styles: {
      fontSize: 8.3,
      cellPadding: 2.5,
      lineColor: [230, 224, 212],
      lineWidth: 0.2,
      textColor: [41, 45, 41],
    },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: 24, halign: 'center' },
      3: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
    },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;

  // 3. Payment History Details
  if (currentY > 245) {
    doc.addPage();
    currentY = 18;
  }
  drawSectionTitle(doc, 'Payment History Details', currentY);

  const paymentRows = periodPayments.map((p) => [
    p.receipt_number,
    format(parseISO(p.payment_date), 'dd MMM yyyy'),
    p.payment_method.replace('_', ' ').toUpperCase(),
    p.transaction_ref || p.notes || '-',
    pdfCurrency(p.amount),
  ]);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Receipt #', 'Date', 'Method', 'Reference / Notes', 'Amount Paid']],
    body: paymentRows.length
      ? paymentRows
      : [['-', '-', '-', 'No payments recorded during this period', pdfCurrency(0)]],
    headStyles: {
      fillColor: [23, 77, 56],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 2.8,
    },
    alternateRowStyles: { fillColor: [250, 247, 240] },
    styles: {
      fontSize: 8.3,
      cellPadding: 2.5,
      lineColor: [230, 224, 212],
      lineWidth: 0.2,
      textColor: [41, 45, 41],
    },
    columnStyles: {
      4: { halign: 'right', fontStyle: 'bold' },
    },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;
  if (currentY > 225) {
    doc.addPage();
    currentY = 18;
  }

  // 4. Financial Summary Box
  drawSectionTitle(doc, 'Account Summary', currentY);

  const summaryRows = [
    ['Breakfast Total', pdfCurrency(invoice.breakfast_total)],
    ['Lunch Total', pdfCurrency(invoice.lunch_total)],
    ['Dinner Total', pdfCurrency(invoice.dinner_total)],
    ['Current Month Charges', pdfCurrency(invoice.current_charges)],
    ['Previous Outstanding Balance', pdfCurrency(invoice.previous_balance)],
    ['Payments Allocated', `-${pdfCurrency(invoice.payments_allocated)}`],
    [
      remaining < 0 ? 'Advance Credit Balance' : 'Remaining Balance Due',
      pdfCurrency(Math.abs(remaining)),
    ],
  ];

  autoTable(doc, {
    startY: currentY + 3,
    body: summaryRows,
    theme: 'grid',
    margin: { left: 102 },
    styles: {
      fontSize: 8.8,
      cellPadding: 2.6,
      lineColor: [226, 218, 203],
      lineWidth: 0.25,
      textColor: [41, 45, 41],
    },
    columnStyles: {
      0: { fillColor: [252, 250, 245] },
      1: { halign: 'right', fontStyle: 'bold', fillColor: [252, 250, 245] },
    },
    didParseCell: (data) => {
      if (data.row.index === summaryRows.length - 1) {
        data.cell.styles.fillColor = [23, 77, 56];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fontSize = 9.5;
      }
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 218, 203);
    doc.setLineWidth(0.3);
    doc.line(14, 281, 196, 281);
    doc.setFontSize(8);
    doc.setTextColor(119, 119, 119);
    doc.text(`Thank you for trusting ${brandName}.`, 14, 286.5);
    doc.text(`Page ${p} of ${pageCount}`, 196, 286.5, { align: 'right' });
  }

  return doc;
}

export async function generateInvoicePDF(
  invoice: MonthlyInvoice,
  settings?: BusinessSettings | null,
  options?: InvoicePDFOptions
) {
  const doc = await buildInvoicePDFDoc(invoice, settings, options);
  await finalizePDF(doc, invoice.invoice_number, `Invoice ${invoice.invoice_number}`);
}

export async function shareInvoicePDF(
  invoice: MonthlyInvoice,
  settings?: BusinessSettings | null,
  options?: InvoicePDFOptions
): Promise<'shared' | 'whatsapp_fallback'> {
  const doc = await buildInvoicePDFDoc(invoice, settings, options);
  const monthLabel = format(new Date(invoice.billing_year, invoice.billing_month - 1, 1), 'MMMM yyyy');
  const message =
    `*Maha Amritham — Monthly Meal Statement*\n` +
    `Invoice: ${invoice.invoice_number}\n` +
    `Customer: ${invoice.customers?.full_name || 'Customer'}\n` +
    `Period: ${monthLabel}\n` +
    `Current Charges: ${formatCurrency(invoice.current_charges)}\n` +
    `Payments Received: ${formatCurrency(invoice.payments_allocated)}\n` +
    `*${Number(invoice.remaining_balance) < 0 ? 'Advance Credit' : 'Remaining Balance Due'}: ${formatCurrency(Math.abs(Number(invoice.remaining_balance)))}*\n\n` +
    `Please find the attached PDF with full daily meal & payment history.`;

  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.split(',')[1] || '';
    const result = await Filesystem.writeFile({
      path: `${invoice.invoice_number}.pdf`,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: `Invoice ${invoice.invoice_number}`,
      text: message,
      url: result.uri,
      dialogTitle: `Share ${invoice.invoice_number}.pdf via WhatsApp`,
    });
    return 'shared';
  }

  const pdfBlob = doc.output('blob');
  const pdfFile = new File([pdfBlob], `${invoice.invoice_number}.pdf`, {
    type: 'application/pdf',
  });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        files: [pdfFile],
        title: `Invoice ${invoice.invoice_number}`,
        text: message,
      });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw err;
      }
      // fall through to download + WhatsApp fallback
    }
  }

  // Desktop browser fallback: save PDF locally + open WhatsApp chat to customer's number
  doc.save(`${invoice.invoice_number}.pdf`);
  const phone = normalizeWhatsAppPhone(invoice.customers?.phone);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return 'whatsapp_fallback';
}

export async function generatePaymentReceiptPDF(payment: Payment, settings?: BusinessSettings | null) {
  const doc = new jsPDF();
  const brandName = settings?.business_name || 'Maha Amritham';
  const pdfCurrency = (val: number) => formatCurrency(val, 'Rs. ');

  doc.setFillColor(23, 77, 56);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(brandName, 14, 12);
  doc.setFontSize(9);
  doc.text('Payment Receipt', 14, 19);
  doc.text(payment.receipt_number, 196, 15, { align: 'right' });

  doc.setTextColor(41, 45, 41);
  autoTable(doc, {
    startY: 36,
    head: [['Field', 'Details']],
    body: [
      ['Receipt Number', payment.receipt_number],
      ['Customer', payment.customers?.full_name || '-'],
      ['Payment Date', format(parseISO(payment.payment_date), 'dd MMM yyyy')],
      ['Amount Paid', pdfCurrency(payment.amount)],
      ['Payment Method', payment.payment_method.replace('_', ' ').toUpperCase()],
      ['Transaction Reference', payment.transaction_ref || '-'],
      ['Type', payment.is_advance ? 'Advance Payment' : 'Invoice / Balance Payment'],
      ['Status', payment.status.toUpperCase()],
      ['Notes', payment.notes || '-'],
    ],
    headStyles: { fillColor: [23, 77, 56], textColor: [255, 255, 255] },
    styles: { fontSize: 10, cellPadding: 4 },
  });

  await finalizePDF(doc, payment.receipt_number, `Receipt ${payment.receipt_number}`);
}
