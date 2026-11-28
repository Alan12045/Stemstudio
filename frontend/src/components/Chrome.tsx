import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export const Logo = () => (
  <span className="logo" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><rect x="1" y="6" width="2" height="4" rx="1" fill="#04130C" /><rect x="5" y="2" width="2" height="12" rx="1" fill="#04130C" /><rect x="9" y="4" width="2" height="8" rx="1" fill="#04130C" /><rect x="13" y="7" width="2" height="2" rx="1" fill="#04130C" /></svg></span>
);
export function AppBar({ children, back }: { children?: ReactNode; back?: boolean }) {
  return (
    <>
    <a className="skip" href="#main">Skip to main content</a>
    <header className="appbar">
      <Link to="/" className="brand" aria-label="Stem Studio home"><Logo />Stem Studio</Link>
      {back && <span className="crumb" aria-hidden="true">/</span>}
      {children}
    </header>
    </>);
}
export const PlayIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>;
export const PauseIcon = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>;
