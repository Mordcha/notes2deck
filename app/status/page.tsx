import { health } from "@/lib/health";
import { LOCAL_TIME_FORMAT } from "@/lib/local-time";
import { socialMeta } from "../site";
export const dynamic = "force-dynamic";
const STATUS_DESC = "Whether the Notes2Deck card generator and account store are up.";
export const metadata = { title: "Status", description: STATUS_DESC, alternates: { canonical: "/status" }, robots: { index: false }, ...socialMeta("/status", "Status", STATUS_DESC) };
const Dot = ({ v }: { v: boolean | null }) => v === null ? <span className="muted">unknown</span> : v ? <span className="ok">● ok</span> : <span className="bad">● down</span>;
export default async function Status() {
  const h = await health();
  const checked = new Date(h.time).toLocaleString("en-US", { ...LOCAL_TIME_FORMAT, timeZone: "UTC" });
  return <main><section><h1>Status</h1><p>{h.ok ? "All systems operational." : "Some systems are degraded."} <span className="small">Checked {checked}</span></p>
    <table className="status"><tbody>
      <tr><td>Card generator</td><td><Dot v={h.engine.ok} /></td></tr>
      <tr><td>Accounts and limits store</td><td><Dot v={h.store.ok} /></td></tr>
    </tbody></table><p className="small">Machine-readable: <a href="/api/health">/api/health</a></p></section></main>;
}
