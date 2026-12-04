export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="page">
      <a className="brand" href="/">
        <img src="/icons/htg-wordmark.png" alt="htg.chat" width={431} height={56} />
        <span>how they grow</span>
      </a>
      {children}
    </div>
  );
}
