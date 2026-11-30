export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="page">
      <a className="brand" href="/">
        <mark>htg.chat</mark>
        <span>how they grow</span>
      </a>
      {children}
    </div>
  );
}
