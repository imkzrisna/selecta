type Props = {
  pos: number;
  total: number;
  approved: number;
  ready: number;
  locked: boolean;
  hold: boolean;
};

export default function DebugBadge(p: Props) {
  if (!import.meta.env.DEV) return null;
  return (
    <div className="debug-badge mono" aria-hidden="true">
      <div>Foto {p.pos} / {p.total}</div>
      <div>Disetujui {p.approved}</div>
      <div>Siap {p.ready}</div>
      <div>Hold {p.hold ? "ya" : "tidak"}</div>
      <div className={p.locked ? "is-locked" : "is-free"}>
        {p.locked ? "TERKUNCI" : "bebas"}
      </div>
    </div>
  );
}
