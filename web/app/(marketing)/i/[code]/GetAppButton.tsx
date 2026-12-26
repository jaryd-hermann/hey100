'use client';

import React, { useState } from 'react';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise((resolve) => setTimeout(resolve, 180)),
      ]);
      return true;
    }
  } catch {
    // Fall back to execCommand below.
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function GetAppButton({
  code,
  storeUrl,
  label = 'Get htg.chat on the App Store',
}: {
  code: string;
  storeUrl: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  const onClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const ok = await copyText(code.toUpperCase());
    if (ok) setCopied(true);
    window.location.href = storeUrl;
  };

  return (
    <div className="cta">
      <a className="btn white pill" href={storeUrl} onClick={(e) => void onClick(e)}>
        {copied ? 'Code copied · Opening App Store…' : label}
      </a>
    </div>
  );
}
