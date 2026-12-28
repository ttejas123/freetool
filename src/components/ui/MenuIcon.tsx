/**
 * The header's menu button icon. Every variant turns into a close mark (×) when the menu is open.
 * Pick one with MENU_ICON in AppLayout.
 *
 * plus    – the original +, turns 45° into ×
 * burger  – two lines that cross into ×
 * lines3  – classic three-line hamburger, middle line fades, outer lines cross
 * grid    – 3×3 dots (an "apps" launcher) that gather into ×
 * dots    – three horizontal dots (more) that fold into ×
 * pill    – a filled brand-purple circle with a white + inside
 */
export type MenuIconVariant = 'plus' | 'burger' | 'lines3' | 'grid' | 'dots' | 'pill';

// 24×24 box; every line is 20px wide at left 2px, so rotating two of them at the same top gives a centred ×.
const line = 'absolute left-[2px] h-[1.5px] w-5 rounded-full bg-current transition-all duration-300 ease-out';
const cross = 'top-[11px]';

export const MenuIcon = ({ variant, open }: { variant: MenuIconVariant; open: boolean }) => {
  switch (variant) {
    case 'burger':
      return (
        <span className="relative block w-6 h-6" aria-hidden>
          <span className={`${line} ${open ? `${cross} rotate-45` : 'top-[8px]'}`} />
          <span className={`${line} ${open ? `${cross} -rotate-45` : 'top-[15px] !w-3'}`} />
        </span>
      );

    case 'lines3':
      return (
        <span className="relative block w-6 h-6" aria-hidden>
          <span className={`${line} ${open ? `${cross} rotate-45` : 'top-[5px]'}`} />
          <span className={`${line} ${cross} ${open ? 'opacity-0 scale-x-0' : ''}`} />
          <span className={`${line} ${open ? `${cross} -rotate-45` : 'top-[17px]'}`} />
        </span>
      );

    case 'grid': {
      // 3×3 dots; when open, only the diagonals stay, forming an ×.
      const diagonal = new Set([0, 2, 4, 6, 8]);
      return (
        <span className="grid grid-cols-3 gap-[3px]" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <span
              key={i}
              className={`block w-[4px] h-[4px] rounded-full bg-current transition-all duration-300 ${open && !diagonal.has(i) ? 'opacity-0 scale-0' : ''}`}
            />
          ))}
        </span>
      );
    }

    case 'dots':
      return (
        <span className="relative block w-6 h-6" aria-hidden>
          {open ? (
            <>
              <span className={`${line} ${cross} rotate-45`} />
              <span className={`${line} ${cross} -rotate-45`} />
            </>
          ) : (
            <span className="absolute inset-0 flex items-center justify-center gap-[3px]">
              {[0, 1, 2].map((i) => (
                <span key={i} className="block w-[4.5px] h-[4.5px] rounded-full bg-current" />
              ))}
            </span>
          )}
        </span>
      );

    case 'pill':
      return (
        <span
          className={`relative flex items-center justify-center w-9 h-9 rounded-full bg-ft-purple text-white transition-transform duration-300 ${open ? 'rotate-45' : ''}`}
          aria-hidden
        >
          <span className="absolute w-4 h-[1.5px] rounded-full bg-current" />
          <span className="absolute w-[1.5px] h-4 rounded-full bg-current" />
        </span>
      );

    case 'plus':
    default:
      return (
        <span className={`relative block w-6 h-6 transition-transform duration-300 ${open ? 'rotate-45' : ''}`} aria-hidden>
          <span className={`${line} ${cross}`} />
          <span className={`${line} ${cross} rotate-90`} />
        </span>
      );
  }
};
