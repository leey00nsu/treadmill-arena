import type { CollectionItem } from "@/entities/collection/types";
import art from "../collection/appearance.module.css";
import styles from "./cheers.module.css";

export function AudienceAuthor({ nickname, title }: { nickname?: string; title?: CollectionItem }) {
  if (!nickname && !title) return null;
  return (
    <span className={styles.author}>
      {title && <strong className={art.tone} data-grade={title.grade}>
        {nickname ? `[${title.name}]` : title.name}
      </strong>}{" "}
      {nickname && <span className={styles.nickname}>{nickname}</span>}
    </span>
  );
}
