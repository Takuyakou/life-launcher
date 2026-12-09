import { useRef, useState, type MutableRefObject } from "react";
import { AnimatePresence } from "motion/react";
import {
  createSearchPaletteController,
  type SearchPaletteInputs,
} from "../app/searchPaletteController";
import { probeRender } from "../app/renderProbe";
import { ExitPresence } from "./ExitPresence";
import { SearchPalette } from "./SearchPalette";

export type SearchPaletteHostProps = {
  inputs: SearchPaletteInputs;
  /** Read by the Ctrl+F handler in useModalsAndFocus at key time. */
  searchOpenRef: MutableRefObject<boolean>;
};

// V170 A1: the search window keeps its own state (open, query, busy, the element to give focus
// back to). App and DashboardModals no longer re-render while the user types in it. The markup is
// the block that was in DashboardModals, unchanged, so the DOM and the order of the surfaces stay
// the same. The host is always mounted, so opening resets the query as before, even when the
// palette is still playing its close motion.
export function SearchPaletteHost({ inputs, searchOpenRef }: SearchPaletteHostProps) {
  probeRender("SearchPaletteHost");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const searchOpenerRef = useRef<HTMLElement | null>(null);
  searchOpenRef.current = searchOpen;

  // A plain function (no React state or effect); it also points inputs.openSearchRef at this
  // render's openSearchPalette, as it did when App called it.
  const { closeSearchPalette, runSearchItem, searchSections } = createSearchPaletteController({
    ...inputs,
    searchBusy,
    searchOpenerRef,
    searchOpen,
    searchQuery,
    setSearchBusy,
    setSearchOpen,
    setSearchQuery,
  });

  return (
    <AnimatePresence initial={false}>
      {searchOpen && (
        <ExitPresence key="search">
          {(_exiting, exitProps) => (
            <SearchPalette
              exitProps={exitProps}
              busy={searchBusy}
              onActivate={(item, mode) => void runSearchItem(item, mode)}
              onClose={closeSearchPalette}
              onQueryChange={setSearchQuery}
              query={searchQuery}
              sections={searchSections}
            />
          )}
        </ExitPresence>
      )}
    </AnimatePresence>
  );
}
