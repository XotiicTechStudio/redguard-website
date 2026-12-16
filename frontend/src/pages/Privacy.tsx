import { Link } from "react-router-dom";

const ROWS = [
  ["Boy or girl", "Nothing. Your answer only changes the text and the voice. It stays in your browser tab and is never sent to us."],
  ["Games and confessions", "Nothing. Whatever you type or click there stays on the page."],
  ["Reviews", "The name and text you type. They appear only after someone approved them."],
  ["Security", "To stop spam and break-in attempts, your IP address is turned into a scrambled code. The address itself isn't stored, only the site's owner can see the code, and it's deleted after 14 days."],
  ["Naughty List", "A server's name, icon, date, reason and invite link, only when its owner agreed. Member names, messages and IDs are never shown. Message us on Discord to have an entry removed."],
  ["Tracking", "No ads, no analytics and no tracking cookies."],
];
export default function Privacy() {
  return <main className="mx-auto max-w-2xl px-5 py-16"><h1 className="m-0 font-creep text-5xl font-normal">Privacy</h1>
    <dl className="mb-10 mt-8 grid gap-6 text-[16px]">{ROWS.map(([what, text]) => <div key={what}><dt className="mb-1 font-semibold">{what}</dt><dd className="m-0 text-mute">{text}</dd></div>)}</dl>
    <Link to="/" className="font-semibold underline decoration-blood underline-offset-4">Back to the front page</Link></main>;
}
