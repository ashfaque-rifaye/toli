export function BrandMark({ size = 34 }: { size?: number }) {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    return [50 + 27 * Math.cos(a), 50 + 27 * Math.sin(a)];
  });
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <rect width="100" height="100" rx="24" fill="#16181c" />
      {pts.map(([x, y], i) =>
        i === 5 ? (
          <circle key={i} cx={x} cy={y} r="5.6" fill="none" stroke="var(--lime)" strokeWidth="2" strokeDasharray="2.2 2" />
        ) : (
          <circle key={i} cx={x} cy={y} r="6" fill="var(--lime)" />
        ),
      )}
      <path d="M40 50h20M50 40v20" stroke="#F4F5F7" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <BrandMark />
      <span>toli</span>
    </div>
  );
}
