"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useId, useState } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import {
  PixelButton, PixelPanel, PixelTab, PixelTabContent, PixelTabList, PixelTabs, PixelVolumeRange,
} from "@/shared/ui/pixel/pixel-ui";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import type { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import styles from "./arena-settings.module.css";

type SettingsProps = { feedback: ReturnType<typeof usePixelFeedback> };

function Choice({ label, enabled, disabled, onChange }: {
  label: string;
  enabled: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={styles.row} role="radiogroup" aria-labelledby={id}>
      <span id={id}>{label}</span>
      <div className={styles.choices}>
        {[true, false].map(value => (
          <label key={String(value)}>
            <input type="radio" name={id} checked={enabled === value} disabled={disabled}
              onChange={() => onChange(value)} />
            <span>{value ? "ON" : "OFF"}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

const soundChannels = [
  ["bgm", "BGM"], ["effects", "효과음"], ["crowd", "관중"], ["announcer", "아나운서"],
] as const;

function SettingsTabs({ feedback }: SettingsProps) {
  const { reduced, systemReduced, setManualReduced, sound, audioStatus, volume, arenaSound, toggleAudio } = feedback;
  const [tab, setTab] = useState("general");
  const [horizontal, setHorizontal] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 620px)");
    const update = () => setHorizontal(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return (
    <PixelTabs value={tab} orientation={horizontal ? "horizontal" : "vertical"}
      className={styles.tabs} onValueChange={value => { setTab(value); sound("click"); }}>
      <PixelPanel className={styles.categories}>
        {/* Keep a single tab stop so Shift+Tab wraps from the active choice to 닫기. */}
        <PixelTabList aria-label="설정 분류" className={styles.list} tabIndex={-1}>
          <PixelTab value="general" tabIndex={tab === "general" ? 0 : -1}><PixelIcon name="monitor" />일반</PixelTab>
          <PixelTab value="sound" tabIndex={tab === "sound" ? 0 : -1}><PixelIcon name="volume-3" />사운드</PixelTab>
        </PixelTabList>
      </PixelPanel>
      <PixelPanel className={styles.panel}>
        <PixelTabContent value="general">
          <h3>일반 설정</h3>
          <Choice label="동작 줄이기" enabled={reduced} disabled={systemReduced}
            onChange={value => { sound("click"); setManualReduced(value); }} />
          <p>{systemReduced ? "시스템 설정에 따라 동작을 줄이고 있습니다." : "홈 등장 애니메이션, 도감 자동 회전, 화면 흔들림, 파편, 폭죽 효과를 끕니다."}</p>
        </PixelTabContent>
        <PixelTabContent value="sound">
          <h3>사운드 설정</h3>
          <Choice label={arenaSound ? "전체 무음" : "무음"} enabled={arenaSound?.muted ?? volume === 0}
            onChange={toggleAudio} />
          {arenaSound ? soundChannels.map(([key, name]) => (
            <div key={key} className={`${styles.row} ${styles.channel}`}>
              <span>{name}</span>
              <PixelVolumeRange label={`${name} 음량`} volume={arenaSound[key]}
                setVolume={value => feedback.setChannel(key, value)} />
            </div>
          )) : (
            <div className={styles.row}>
              음량
              <PixelVolumeRange volume={volume} setVolume={feedback.setVolume} />
            </div>
          )}
          {audioStatus === "failed" && (arenaSound ? (
            <>
              <p role="alert">소리를 재생할 수 없습니다.</p>
              <PixelButton onClick={feedback.retryAudio}>소리 다시 시도</PixelButton>
            </>
          ) : <p role="alert">소리를 재생할 수 없습니다. 무음을 해제해 다시 시도하세요.</p>)}
        </PixelTabContent>
        <footer>
          <Dialog.Close asChild>
            <PixelButton variant="default"><PixelIcon name="check" />닫기</PixelButton>
          </Dialog.Close>
        </footer>
      </PixelPanel>
    </PixelTabs>
  );
}

export function ArenaSettings({ feedback }: SettingsProps) {
  return (
    <Dialog.Root onOpenChange={() => feedback.sound("click")}>
      <Dialog.Trigger asChild>
        <PixelButton aria-label="경기장 설정" className={styles.gear}>
          <PixelIcon name="settings-cog" />
        </PixelButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay}>
          <Dialog.Content className={`${theme.theme} ${pixel.frame} ${styles.dialog}`} data-reduced={feedback.reduced}>
            <div className={`${pixel.scroll} ${styles.body}`}>
              <header>
                <PixelIcon name="settings-cog" size={48} />
                <div>
                  <Dialog.Title>설정 <span>(SETTINGS)</span></Dialog.Title>
                  <Dialog.Description>변경 사항은 바로 적용됩니다.</Dialog.Description>
                </div>
              </header>
              <SettingsTabs feedback={feedback} />
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
