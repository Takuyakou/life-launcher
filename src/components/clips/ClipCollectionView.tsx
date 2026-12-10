import type { ClipCollection } from "../../types";
import { UiIcon } from "../UiIcon";

type ClipCollectionViewProps = {
  collection: ClipCollection;
};

/**
 * v1.8.0 C1: the body of a clip collection in the instruction viewer. The cards, the link field and
 * the import come with the import itself; until then a collection shows how many clips it holds.
 */
export function ClipCollectionView({ collection }: ClipCollectionViewProps) {
  return (
    <div className="clipCollection" data-clip-count={collection.itemCount}>
      {collection.itemCount === 0 ? (
        <div className="instructionEmptyState">
          <UiIcon className="clipCollectionEmptyIcon" name="clips" size={24} />
          <strong>クリップはまだありません</strong>
          <span>X のポストや記事のリンクを取り込むと、ここに並びます。</span>
        </div>
      ) : (
        <div className="instructionEmptyState">
          <UiIcon className="clipCollectionEmptyIcon" name="clips" size={24} />
          <strong>{collection.itemCount} 件のクリップ</strong>
        </div>
      )}
    </div>
  );
}
