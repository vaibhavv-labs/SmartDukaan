import Topbar from './Topbar';

export default function PageWrapper({ title, titleHi, titleMr, children }) {
  return (
    <>
      <Topbar title={title} titleHi={titleHi} titleMr={titleMr} />
      <div className="max-w-[1680px] mx-auto p-4 md:p-5 lg:p-7 space-y-5 lg:space-y-6">
        {children}
      </div>
    </>
  );
}
