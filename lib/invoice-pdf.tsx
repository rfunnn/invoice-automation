import { readFileSync } from "node:fs";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { date, invoiceNo, money, quoteNo } from "./domain";
import { invoiceTotals, lockDate, type InvoiceSnapshot } from "./invoice";

const asset = (f: string) => path.join(process.cwd(), "assets", f);
// Passed as data because a Windows path like D:\\... is mistaken for a web address.
const logo = { data: readFileSync(asset("logo.jpg")), format: "jpg" as const };
Font.register({
  family: "DejaVu",
  fonts: [
    { src: asset("fonts/DejaVuSans.ttf") },
    { src: asset("fonts/DejaVuSans-Bold.ttf"), fontWeight: 700 },
  ],
});
Font.registerHyphenationCallback((w) => [w]);

const GREY = "#666666";
const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 8.6, paddingVertical: 50, paddingHorizontal: 62, color: "#000", lineHeight: 1.35 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  b: { fontWeight: 700 },
  bar: { backgroundColor: GREY, color: "#fff", fontWeight: 700, paddingVertical: 2, paddingLeft: 3, paddingRight: 44, marginTop: 16 },
  line: { paddingLeft: 3, paddingRight: 44 },
  sec: { marginTop: 11 },
  sub: { paddingLeft: 60 },
});

function Rich({ text }: { text: string }) {
  return <>{text.split("**").map((t, i) => <Text key={i} style={i % 2 ? s.b : {}}>{t}</Text>)}</>;
}
function Line({ label, value, bold }: { label: string; value?: string; bold?: boolean }) {
  return (
    <View style={[s.row, s.line]} wrap={false}>
      <Text style={[{ flex: 1, paddingRight: 12 }, bold ? s.b : {}]}>{label}</Text>
      <Text>{value ?? ""}</Text>
    </View>
  );
}

/** Where to pay. Taken from the current settings, so every invoice shows today's account. The QR is a JPG or PNG. */
export type Bank = { name: string; accountName: string; accountNo: string; qr?: { data: Buffer; format: "jpg" | "png" } };

/** A quotation is printed like an invoice, but shows the full total and asks for the deposit instead of taking it off. */
function InvoiceDoc({ n, issuedOn, d, bank, validUntil }: { n: number; issuedOn: string; d: InvoiceSnapshot; bank?: Bank; validUntil?: string }) {
  const t = invoiceTotals(d), quote = validUntil !== undefined, title = quote ? "Quotation" : "Invoice", no = quote ? quoteNo(n) : invoiceNo(n);
  const meta = quote ? [["QUOTATION #", no], ["DATE", date(issuedOn)], ["VALID UNTIL", date(validUntil)]]
    : [["INVOICE #", no], ["DATE", date(issuedOn)], ["DUE DATE", date(d.eventDate)]];
  return (
    <Document title={`${title} ${no}`} author={d.business.name}>
      <Page size="A4" style={s.page}>
        <View style={[s.row, { alignItems: "center" }]}>
          <View style={{ flexDirection: "row" }}>
            <Image src={logo} style={{ width: 62, height: 62, marginRight: 6 }} />
            <View style={{ justifyContent: "space-between", paddingVertical: 2 }}>
              <Text style={[s.b, { fontSize: 10 }]}>{d.business.name}</Text>
              <Text>{d.business.phone}</Text>
              <Text>{d.business.email}</Text>
            </View>
          </View>
          <Text style={[s.b, { fontSize: 27 }]}>{title}</Text>
        </View>

        <View style={[s.row, s.line, { marginTop: 16 }]}>
          <View style={{ flex: 1, paddingRight: 24, gap: 5 }}>
            <Text style={s.b}>{quote ? "QUOTE FOR" : "BILL TO"}</Text>
            <Text style={s.b}>{d.client.name.toUpperCase()}</Text>
            <Text>{d.client.venue.toUpperCase()}</Text>
            <Text>{d.client.state.toUpperCase()}</Text>
            <Text>{d.client.phone}</Text>
          </View>
          <View style={{ width: 155, gap: 5, paddingTop: 17 }}>
            {meta.map(([k, v], i) => (
              <View key={k} style={s.row}><Text style={s.b}>{k}</Text><Text style={i === 2 ? s.b : {}}>{v}</Text></View>
            ))}
          </View>
        </View>

        <View style={[s.row, s.bar]}><Text>DESCRIPTION</Text><Text>AMOUNT (RM)</Text></View>
        <View style={{ marginTop: 3 }}>
          <Line label={`PACKAGE ${d.packageName.toUpperCase()}`} value={money(d.priceSen)} bold />
          {d.inclusions.map((x) => <Line key={x} label={`• ${x}`} />)}
          <Line label={d.time} />
        </View>

        {d.addons.length > 0 && (
          <View style={s.sec}>
            <Line label="ADD-ONS" bold />
            {d.addons.map((a, i) => <Line key={i} label={`• ${a.label}`} value={money(a.sen)} />)}
          </View>
        )}
        <View style={s.sec}>
          <Line label="DISCOUNT" value={d.discountSen ? money(-d.discountSen) : undefined} bold />
          <Text style={s.sub}>• {d.discountSen ? d.discountNote || "Discount" : "N/A"}</Text>
        </View>
        <View style={s.sec}>
          <Line label="TRANSPORTATION" value={d.transportSen ? money(d.transportSen) : "FREE"} bold />
          <Text style={s.sub}>• {d.client.state.toUpperCase()}</Text>
        </View>

        <View style={[s.row, { marginTop: 12, borderTop: "1.5pt solid #000", borderBottom: "1.5pt solid #000", backgroundColor: "#eee", paddingVertical: 2, paddingRight: 44 }]}>
          <Text style={[s.b, { width: 290, textAlign: "right" }]}>SUBTOTAL</Text><Text style={s.b}>{money(t.subtotal)}</Text>
        </View>
        <View style={s.sec}>
          <Line label={quote ? "DEPOSIT TO LOCK DATE" : "DEPOSIT"} value={money(quote ? d.depositSen : -d.depositSen)} bold />
          <Text style={s.sub}>• {quote ? "Event date" : "Lock date"} {lockDate(d)}</Text>
        </View>
        <View wrap={false} style={{ marginTop: 14, borderTop: "1.5pt solid #000", alignItems: "flex-end" }}>
          <View style={[s.row, { backgroundColor: GREY, color: "#fff", width: 268, paddingVertical: 8, paddingLeft: 10, paddingRight: 44 }]}>
            <Text style={[s.b, { fontSize: 10 }]}>{quote ? "TOTAL" : "TOTAL AMOUNT DUE"}</Text><Text style={[s.b, { fontSize: 10 }]}>{money(quote ? t.subtotal : t.due)}</Text>
          </View>
        </View>
        {quote && <Text style={{ marginTop: 10, color: GREY }}>
          This quotation does not reserve the date. The date is locked once the {money(d.depositSen)} deposit is paid, subject to availability.
          Balance after deposit: {money(t.due)}.</Text>}

        {bank && (!!bank.accountNo || !!bank.qr) && (
          <View wrap={false} style={[s.row, { marginTop: 16, border: "1pt solid #000", padding: 8, alignItems: "center" }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[s.b, { fontSize: 10 }]}>PAYMENT DETAILS</Text>
              {!!bank.name && <Text>Bank: <Text style={s.b}>{bank.name}</Text></Text>}
              {!!bank.accountName && <Text>Account name: <Text style={s.b}>{bank.accountName}</Text></Text>}
              {!!bank.accountNo && <Text>Account number: <Text style={s.b}>{bank.accountNo}</Text></Text>}
              <Text style={{ color: GREY }}>Please send the receipt to us on WhatsApp after paying.</Text>
            </View>
            {bank.qr && <Image src={bank.qr} style={{ width: 90, height: 90, objectFit: "contain" }} />}
          </View>
        )}

        <Text style={[s.b, { fontSize: 12.5, marginTop: 20, marginBottom: 6 }]} minPresenceAhead={60}>Terms & Conditions</Text>
        {d.tnc.split("\n").map((l) => l.trim()).filter(Boolean).map((l, i) => l.startsWith("## ")
          ? <Text key={i} style={[s.b, { marginTop: 5 }]}>{l.slice(3)}</Text>
          : (
            <View key={i} style={{ flexDirection: "row", marginTop: 1.5, paddingLeft: 12 }} wrap={false}>
              <Text style={{ width: 10 }}>•</Text><Text style={{ flex: 1 }}><Rich text={l} /></Text>
            </View>
          ))}
      </Page>
    </Document>
  );
}

export const renderInvoice = (n: number, issuedOn: string, d: InvoiceSnapshot, bank?: Bank) =>
  renderToBuffer(<InvoiceDoc n={n} issuedOn={issuedOn} d={d} bank={bank} />);
export const renderQuotation = (n: number, issuedOn: string, validUntil: string, d: InvoiceSnapshot) =>
  renderToBuffer(<InvoiceDoc n={n} issuedOn={issuedOn} d={d} validUntil={validUntil} />);
