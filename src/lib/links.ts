import { config } from './config';

/** Public web pages (invites, share cards). hey100.com carries the app's universal links. */
export const WEB = config.webUrl ?? 'https://hey100.com';

export const inviteLink = (code: string) => `${WEB}/i/${code}`;
export const shareLink = (id: string) => `${WEB}/a/${id}`;
