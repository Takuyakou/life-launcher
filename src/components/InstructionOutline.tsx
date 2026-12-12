import { useLayoutEffect, useRef, useState, type RefObject } from "react";

type Props = { content: RefObject<HTMLDivElement | null>; markup: string };

// Use the already sanitized DOM. Heading text and IDs need not be unique.
export function InstructionOutline({ content, markup }: Props) {
  const [headings, setHeadings] = useState<HTMLElement[]>([]);
  const [active, setActive] = useState(0);
  const nav = useRef<HTMLElement>(null);
  const jump = useRef<{ index: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const body = content.current;
    const article = body?.querySelector(".instructionMarkdown");
    if (!body || !article) return;
    const rows = Array.from(article.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")).filter(
      (row) => row.textContent?.trim(),
    );
    setHeadings(rows);
    jump.current = null;
    if (!rows.length) return;
    function update() {
      if (!body) return;
      const target = jump.current;
      if (target && Math.abs(body.scrollTop - target.top) < 1) {
        setActive(target.index);
        return;
      }
      jump.current = null;
      const limit = body.getBoundingClientRect().top + 36;
      let i = 0;
      if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 1) {
        i = rows.length - 1;
      } else {
        while (i + 1 < rows.length && rows[i + 1]!.getBoundingClientRect().top <= limit) i++;
      }
      setActive(i);
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(article);
    observer.observe(body);
    body.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      body.removeEventListener("scroll", update);
    };
  }, [content, markup]);

  useLayoutEffect(() => {
    const panel = nav.current;
    const item = panel?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!panel || !item || panel.contains(document.activeElement)) return;
    const top = item.offsetTop;
    if (top < panel.scrollTop) panel.scrollTop = top;
    if (top + item.offsetHeight > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = top + item.offsetHeight - panel.clientHeight;
  }, [active, headings]);

  if (headings.length < 2) return null;
  return (
    <nav aria-label="ページ内目次" className="instructionOutline app-scrollbar" ref={nav}>
      <strong>このページ</strong>
      {headings.map((row, index) => (
        <button
          type="button"
          key={index}
          data-level={row.tagName}
          aria-current={active === index ? "location" : undefined}
          onClick={() => {
            const body = content.current;
            if (!body || !body.contains(row)) return;
            body.scrollTop +=
              row.getBoundingClientRect().top - body.getBoundingClientRect().top - 26;
            jump.current = { index, top: body.scrollTop };
            setActive(index);
          }}
        >
          {row.textContent}
        </button>
      ))}
    </nav>
  );
}
