import Image from "next/image";
import styles from "./thumbnail.module.css";

type Props = {
  id: string;
  src: string | null;
  size: number;
  className: string;
};

export function RacerThumbnail({ id, src, size, className }: Props) {
  // 같은 레이서도 과거 출전에는 흰 배경 사진이 남아 있어 실제 이미지 경로로 판별한다.
  const path = src?.split(/[?#]/, 1)[0];
  const photo = path?.endsWith(`/racers/base/${id}.png`) || path?.endsWith(`/props/base/${id}.png`);
  return (
    <span className={`${styles.art} ${className}`} data-racer={id} data-photo={photo || undefined}>
      {src && <Image unoptimized width={size} height={size} src={src} alt="" draggable={false} />}
    </span>
  );
}
