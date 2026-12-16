import { Link } from "react-router-dom";

export default function NotFound() {
  return <main className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
    <h1 className="m-0 font-creep text-6xl font-normal text-hot">Nothing here</h1><p className="m-0 text-mute">You weren't supposed to end up here. Nobody was.</p>
    <Link to="/" className="font-semibold underline decoration-blood underline-offset-4">Back to the front page</Link></main>;
}
