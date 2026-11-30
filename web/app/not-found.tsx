import { OpenApp } from '@/components/OpenApp';

export default function NotFound() {
  return (
    <div className="page">
      <a className="brand" href="/">
        <mark>htg.chat</mark>
        <span>how they grow</span>
      </a>
      <h1>Nothing here.</h1>
      <p className="lede">This invite or shared answer is gone, or the link is wrong.</p>
      <OpenApp path="(tabs)/chats" />
    </div>
  );
}
