import { APP_STORE_URL, appLink } from '@/lib/site';

export function storeUrl() {
  return APP_STORE_URL;
}

export function OpenApp({
  path,
  label = 'Get htg.chat on the App Store',
}: {
  path: string;
  label?: string;
}) {
  const store = storeUrl();
  return (
    <div className="cta">
      <a className="btn accent" href={store}>
        {label}
      </a>
      <a className="btn ghost" href={appLink(path)}>
        I already have the app
      </a>
    </div>
  );
}
