import { CloseOutlined } from '@ant-design/icons';
import { App as AntApp, App, Button, Drawer, Grid, Layout, Tabs, theme } from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BlockSelectorModal } from './components/BlockSelectorModal';
import type { CanvasContainerHandle } from './components/CanvasContainer';
import { CanvasContainer } from './components/CanvasContainer';
import { DirectoryPickerModal } from './components/DirectoryPickerModal';
import { DropOverlay } from './components/DropOverlay';
import { HelpPanel } from './components/HelpPanel';
import type { DirectoryFiles } from './components/Navbar';
import { Navbar } from './components/Navbar';
import { StatusBar } from './components/StatusBar';
import TileDescriptions from './components/TileDescriptions';
import { WorldPickerModal } from './components/WorldPickerModal';
import { WorldPropertiesList } from './components/WorldPropertiesList';
import { WorldSpread } from './components/WorldSpread';
import { useBlockHighlight } from './hooks/useBlockHighlight';
import { useBlockOptions } from './hooks/useBlockOptions';
import { useFileDrop } from './hooks/useFileDrop';
import { useDebouncedValue } from './hooks/useDebouncedValue';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMaskOpacity } from './hooks/useMaskOpacity';
import { useNative } from './hooks/useNative';
import { useTileSelection } from './hooks/useTileSelection';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { useWorldLoader } from './hooks/useWorldLoader';
import { isFileChangedError, rereadFile } from './lib/fileSource';
import { isNative, NATIVE_DOWNLOAD_URL, openNativeDownload, openWorldFileDialog } from './lib/native';
import { findPylons } from './lib/pylons';
import { readPlayerMap, type PlayerMap } from './lib/readPlayerMap';
import { toWorldPosition } from './lib/tileDisplayFields';
import { sets } from './sets';

// The descriptive <title> from index.html, which search results show.
const DEFAULT_TITLE = document.title;

/**
 * Sizes the app's outer wrappers from their insets instead of `height: 100%`.
 * In Firefox on Android, AdSense serves an oversized ad into the footer and
 * writes `height: auto !important` inline onto every ancestor up to #root to
 * fit it, which beats any height we set. An absolutely positioned box with
 * `inset: 0` gets its height from top/bottom, so that override has no effect.
 */
const FILL_PARENT: React.CSSProperties = { position: 'absolute', inset: 0 };

function NotificationBridge({ notificationRef }: { notificationRef: React.RefObject<ReturnType<typeof App.useApp>['notification'] | null> }) {
  const { notification } = App.useApp();
  notificationRef.current = notification;
  return null;
}

function UpdateNotifier() {
  const { notification } = App.useApp();
  const { t } = useTranslation();
  const updateType = useUpdateCheck();
  const shownRef = useRef(false);

  useEffect(() => {
    if (!updateType || shownRef.current) return;
    shownRef.current = true;

    if (updateType === 'web') {
      notification.info({
        key: 'update',
        title: t('update_available'),
        description: t('update_available_web_description'),
        placement: 'bottomRight',
        duration: 0,
        actions: (
          <Button type="primary" size="small" onClick={() => window.location.reload()}>
            {t('update_now')}
          </Button>
        ),
      });
    } else {
      notification.info({
        key: 'update',
        title: t('update_available'),
        description: (
          <>
            {t('update_available_native_description')}{' '}
            <a
              href={NATIVE_DOWNLOAD_URL}
              onClick={(e) => { e.preventDefault(); openNativeDownload(); }}
            >
              {NATIVE_DOWNLOAD_URL.replace(/^https?:\/\//, '')}
            </a>
          </>
        ),
        placement: 'bottomRight',
        duration: 0,
      });
    }
  }, [updateType, notification, t]);

  return null;
}

export default function AppContent() {
  const canvasRef = useRef<CanvasContainerHandle>(null);
  const contentAreaRef = useRef<HTMLDivElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const worldFileInputRef = useRef<HTMLInputElement>(null);
  const playerMapRef = useRef<PlayerMap | null>(null);
  const notificationRef = useRef<ReturnType<typeof App.useApp>['notification'] | null>(null);
  const { world, worldRef, status, loadWorldFile, isWorldLoading } = useWorldLoader(canvasRef, {
    onWorldSized: () => {
      if (playerMapRef.current) canvasRef.current?.renderFogOverlay(playerMapRef.current);
    },
    onError: (error) => showLoadError(error),
  });
  const blockOptions = useBlockOptions();

  const [showWires, setShowWires] = useState(false);
  const [showPylons, setShowPylons] = useState(false);
  const { maskOpacity, setMaskOpacity } = useMaskOpacity();
  // The highlight mask follows the slider live (it's just CSS opacity), but the
  // wire overlay has to be redrawn pixel by pixel, so it waits for a pause.
  const wireMaskOpacity = useDebouncedValue(maskOpacity, 100);
  const [infoPaneCollapsed, setInfoPaneCollapsed] = useState(true);
  const [blocksModalOpen, setBlocksModalOpen] = useState(false);
  const [selectedBlocks, setSelectedBlocks] = useState<string[]>([]);
  const [worldFile, setWorldFile] = useState<File | null>(null);
  const [directoryFiles, setDirectoryFiles] = useState<DirectoryFiles>();
  const [directoryPickerOpen, setDirectoryPickerOpen] = useState(false);
  const [worldPickerOpen, setWorldPickerOpen] = useState(false);
  const [mapFile, setMapFile] = useState<File | null>(null);
  const [playerMap, setPlayerMapState] = useState<PlayerMap | null>(null);
  const setPlayerMap = useCallback((map: PlayerMap | null) => {
    playerMapRef.current = map;
    setPlayerMapState(map);
  }, []);

  const { t } = useTranslation();
  const { token: { colorBgContainer, colorBgBase } } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;

  const { available: nativeAvailable, ready: nativeReady } = useNative();
  const checkingNativeAccess = nativeAvailable && !nativeReady;

  const worldProperties = useMemo(() => {
    if (!world) return {};
    const props: Record<string, unknown> = {};
    Object.keys(world).forEach((key) => {
      const value = world[key];
      const type = typeof value;
      if (type === 'string' || type === 'number' || type === 'boolean' || type === 'bigint') {
        props[key] = value;
      }
    });
    const solid = world._solidBlockCount as number | undefined;
    if (solid && solid > 0) {
      const fmt = (count: number) => {
        const pct = (count / solid).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 2 });
        return `${count.toLocaleString()} (${pct})`;
      };
      const corrupt = world._corruptBlockCount as number | undefined;
      const crimson = world._crimsonBlockCount as number | undefined;
      const hallow = world._hallowBlockCount as number | undefined;
      if (corrupt !== undefined) props.corruptBlocks = fmt(corrupt);
      if (crimson !== undefined) props.crimsonBlocks = fmt(crimson);
      if (hallow !== undefined) props.hallowBlocks = fmt(hallow);
      if (solid !== undefined) props.solidBlocks = solid.toLocaleString();
    }
    return props;
  }, [world]);

  // Only the scalar fields tile position display needs -- not the full WorldData,
  // which also carries several multi-megabyte raw TypedArrays.
  const worldPosition = useMemo(() => world ? toWorldPosition(world) : undefined, [world]);

  // All of the world's pylons, for the Pylons menu (unexplored ones are disabled there).
  const pylons = useMemo(() => world ? findPylons(world) : [], [world]);

  // Counts finished world loads (and reloads), so the footer can request an ad
  // for the new content without being handed the WorldData itself.
  const [worldLoadCount, setWorldLoadCount] = useState(0);
  useEffect(() => {
    if (world) setWorldLoadCount((count) => count + 1);
  }, [world]);

  const {
    findBlock,
    goToTile,
    tileClick,
    tileHover,
    hideTileIndicator,
    hoveredTile,
    selectedTile,
  } = useTileSelection(canvasRef, worldRef, playerMapRef, () => {
    notificationRef.current?.warning({ key: 'match', title: t('no_matches_found'), placement: 'bottomRight' });
  });

  const {
    selectedInfos,
    isHighlighting,
    highlightStatus,
    handleHighlightAll,
    handleClearHighlight,
    handleSetSelect,
  } = useBlockHighlight(canvasRef, worldRef, selectedBlocks, setShowWires, playerMapRef, (count) => {
    if (count) {
      notificationRef.current?.success({ key: 'match', title: t('highlighted_matches', { n: count.toLocaleString() }), placement: 'bottomRight' });
    } else {
      notificationRef.current?.warning({ key: 'match', title: t('no_matches_found'), placement: 'bottomRight' });
    }
  });

  const handleWorldFileSelect = useCallback((f: File) => {
    notificationRef.current?.destroy('error');
    setWorldFile(f);
    setMapFile(null);
    setPlayerMap(null);
    setSelectedBlocks([]);
    loadWorldFile(f);
  }, [loadWorldFile, setPlayerMap]);

  const { isDragging, invalidDrop, dragProps } = useFileDrop(handleWorldFileSelect);

  useEffect(() => {
    if (worldFile?.name) {
      document.title = `${worldFile.name} | TerraMap`;
    } else {
      document.title = DEFAULT_TITLE;
    }
  }, [worldFile]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    if (showWires) {
      canvasRef.current?.renderWireOverlay(w);
    } else {
      canvasRef.current?.clearWireOverlay();
    }
  }, [showWires, world, worldRef, wireMaskOpacity]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    if (showPylons) {
      canvasRef.current?.renderPylonOverlay(findPylons(w, playerMap));
    } else {
      canvasRef.current?.clearPylonOverlay();
    }
  }, [showPylons, world, worldRef, playerMap]);

  useEffect(() => {
    if (playerMap && world) {
      canvasRef.current?.renderFogOverlay(playerMap);
    } else {
      canvasRef.current?.clearFogOverlay();
    }
  }, [playerMap, world]);

  const handleWorldFilesFromDirectory = useCallback((directoryFiles: DirectoryFiles) => {
    setDirectoryFiles(directoryFiles);
    setDirectoryPickerOpen(true);
  }, []);

  const handleDirectoryWorldSelected = useCallback((file: File, mapFile: File | null, playerMap: PlayerMap | null) => {
    handleWorldFileSelect(file);
    setMapFile(mapFile);
    setPlayerMap(playerMap);
    if (playerMap?.percent !== undefined) {
      notificationRef.current?.info({ key: 'explored', title: t('explored_percent', { percent: playerMap?.percent.toLocaleString(undefined, { style: 'percent' }) }), placement: 'bottomRight' });
    }
  }, [handleWorldFileSelect, setPlayerMap, t]);

  // Natively, the system dialog gives a path, so reload can read the world again
  // after Terraria saves it. In a browser, a plain file input is the only picker
  // that can open Terraria's save folders (see fileSource.ts).
  const handleOpenWorld = useCallback(() => {
    if (!isNative()) {
      worldFileInputRef.current?.click();
      return;
    }
    openWorldFileDialog().then(
      (file) => { if (file) handleWorldFileSelect(file); },
      (e: unknown) => {
        console.error(e);
        worldFileInputRef.current?.click();
      },
    );
  }, [handleWorldFileSelect]);

  const showLoadError = useCallback((error: unknown) => {
    const notification = notificationRef.current;
    if (!notification) return;
    if (isFileChangedError(error)) {
      // Only a file picked again can be read: with a player map, that means the
      // folder, so the map is picked again too.
      const reopenFolder = !!mapFile;
      notification.error({
        key: 'error',
        title: t('file_changed_on_disk'),
        description: t('file_changed_on_disk_description'),
        placement: 'bottomRight',
        duration: 0,
        actions: (
          <Button type="primary" size="small" onClick={() => {
            notification.destroy('error');
            if (reopenFolder) directoryInputRef.current?.click();
            else handleOpenWorld();
          }}>
            {reopenFolder ? t('shortcuts.open_folder') : t('open_world_file')}
          </Button>
        ),
      });
    } else {
      const message = !!error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'unknown';
      notification.error({ key: 'error', title: t('error_loading_world', { message }), placement: 'bottomRight', duration: 0 });
    }
  }, [mapFile, handleOpenWorld, t]);

  const handleReloadWorld = useCallback(async () => {
    notificationRef.current?.destroy('error');
    try {
      if (worldFile) {
        // Read the file again where its source allows it (native, or a picked or
        // dropped file handle), so changes saved since it was opened are loaded.
        const freshWorldFile = await rereadFile(worldFile);
        setWorldFile(freshWorldFile);
        setSelectedBlocks([]);
        loadWorldFile(freshWorldFile);
      }
      if (mapFile) {
        const freshMapFile = await rereadFile(mapFile);
        const playerMap = await readPlayerMap(freshMapFile);
        setMapFile(freshMapFile);
        setPlayerMap(playerMap);
        if (playerMap?.percent !== undefined) {
          notificationRef.current?.info({ key: 'explored', title: t('explored_percent', { percent: playerMap?.percent.toLocaleString(undefined, { style: 'percent' }) }), placement: 'bottomRight' });
        }
      }
    } catch (e) {
      showLoadError(e);
    }
  }, [worldFile, mapFile, loadWorldFile, setPlayerMap, showLoadError, t]);

  const handleSaveImage = useCallback(() => {
    const w = worldRef.current;
    if (w) canvasRef.current?.saveImage(`${w.name}.png`);
  }, [worldRef]);

  const handleFindNext = useCallback(() => findBlock(1, selectedInfos), [findBlock, selectedInfos]);
  const handleFindPrev = useCallback(() => findBlock(-1, selectedInfos), [findBlock, selectedInfos]);
  const handleSetSelectWrapped = useCallback((index: number) => {
    const values = handleSetSelect(index, sets);
    if (values) setSelectedBlocks(values);
  }, [handleSetSelect]);

  const shortcutHandlers = useMemo(() => ({
    onClearHighlight: () => handleClearHighlight(),
    onFindNext: () => { if (!isWorldLoading) handleFindNext(); },
    onFindPrevious: () => { if (!isWorldLoading) handleFindPrev(); },
    onGoToDungeon: () => {
      if (isWorldLoading) return;
      const x = worldProperties.dungeonX;
      const y = worldProperties.dungeonY;
      if (typeof x === 'number' && typeof y === 'number') goToTile({ x, y });
    },
    onGoToSpawn: () => {
      if (isWorldLoading) return;
      const x = worldProperties.spawnX;
      const y = worldProperties.spawnY;
      if (typeof x === 'number' && typeof y === 'number') goToTile({ x, y });
    },
    onGoToTile: () => { if (!isWorldLoading) goToTile(); },
    onHideTileIndicator: () => hideTileIndicator(),
    onHighlight: () => { if (!isWorldLoading) handleHighlightAll(); },
    onOpenBlocks: () => { if (!isWorldLoading) setBlocksModalOpen(true); },
    onOpenFolder: () => directoryInputRef.current?.click(),
    onOpenWorld: handleOpenWorld,
    onReloadWorld: () => { if (!isWorldLoading) void handleReloadWorld(); },
    onResetZoom: () => canvasRef.current?.resetZoom(),
    onToggleInfoPane: () => setInfoPaneCollapsed((siderCollapsed) => !siderCollapsed),
    onTogglePylons: () => { if (!isWorldLoading) setShowPylons((showPylons) => !showPylons); },
    onToggleWires: () => { if (!isWorldLoading) setShowWires((showWires) => !showWires); },
    onZoomIn: () => canvasRef.current?.zoomIn(),
    onZoomOut: () => canvasRef.current?.zoomOut(),
  }), [isWorldLoading, handleFindNext, handleFindPrev, goToTile, hideTileIndicator, handleHighlightAll, handleClearHighlight, handleReloadWorld, handleOpenWorld, worldProperties]);

  useKeyboardShortcuts(shortcutHandlers);

  return (
    <AntApp style={FILL_PARENT}>
      <NotificationBridge notificationRef={notificationRef} />
      <UpdateNotifier />
      <div
        {...dragProps}
        style={{ ...FILL_PARENT, backgroundColor: colorBgContainer }}
      >
        <DropOverlay isDragging={isDragging} invalidDrop={invalidDrop} />
        <Layout style={FILL_PARENT}>
          <Layout.Header style={{ backgroundColor: colorBgBase, height: 'auto', lineHeight: 'normal', padding: '8px', display: 'flex', alignItems: 'center' }}>
            <Navbar
              directoryInputRef={directoryInputRef}
              infoPaneOpen={!infoPaneCollapsed}
              maskOpacity={maskOpacity}
              setMaskOpacity={setMaskOpacity}
              isHighlighting={isHighlighting}
              isWorldLoading={isWorldLoading}
              checkingNative={checkingNativeAccess}
              nativeAvailable={nativeAvailable}
              npcs={world?.npcs ?? []}
              pylons={pylons}
              isTileExplored={(x, y) => {
                const pm = playerMapRef.current;
                if (!pm || !world) return true;
                return !!pm.explored[Math.floor(x) * world.height + Math.floor(y)];
              }}
              onChooseWorld={() => setWorldPickerOpen(true)}
              onClearHighlight={handleClearHighlight}
              onGoToTile={goToTile}
              onHideTargetIndicator={hideTileIndicator}
              onHighlightAll={handleHighlightAll}
              onNextBlock={handleFindNext}
              onOpenBlocks={() => setBlocksModalOpen(true)}
              onOpenWorld={handleOpenWorld}
              onPrevBlock={handleFindPrev}
              onReloadWorld={handleReloadWorld}
              onResetZoom={() => canvasRef.current?.resetZoom()}
              onSaveImage={handleSaveImage}
              onSetSelect={handleSetSelectWrapped}
              onWorldFileSelect={handleWorldFileSelect}
              onWorldFilesFromDirectory={handleWorldFilesFromDirectory}
              onZoomIn={() => canvasRef.current?.zoomIn()}
              onZoomOut={() => canvasRef.current?.zoomOut()}
              setInfoPaneOpen={(value) => setInfoPaneCollapsed(!value)}
              sets={sets}
              setShowPylons={setShowPylons}
              setShowWires={setShowWires}
              showPylons={showPylons}
              showWires={showWires}
              worldFileInputRef={worldFileInputRef}
              worldLoaded={!!world}
              worldProperties={worldProperties}
            />
          </Layout.Header>
          <div ref={contentAreaRef} style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative', display: 'flex' }}>
            <Layout.Content
              style={{
                padding: 0,
                margin: 0,
                background: colorBgContainer,
                overflow: 'auto',
              }}>
              {!world && !isWorldLoading && <HelpPanel
                directoryInputRef={directoryInputRef}
                checkingNative={checkingNativeAccess}
                nativeAvailable={nativeAvailable}
                onChooseWorld={() => setWorldPickerOpen(true)}
                onOpenWorld={handleOpenWorld} />}
              <div style={{ display: world || isWorldLoading ? 'block' : 'none', height: '100%' }}>
                <CanvasContainer
                  ref={canvasRef}
                  maskOpacity={maskOpacity}
                  onTileHover={tileHover}
                  onTileClick={tileClick}
                  handleTileDoubleClick={hideTileIndicator}
                />
              </div>
            </Layout.Content>

            <Drawer
              closable={false}
              getContainer={() => contentAreaRef.current!}
              mask={false}
              open={!infoPaneCollapsed}
              onClose={() => setInfoPaneCollapsed(true)}
              placement={isMobile ? "bottom" : "right"}
              rootStyle={{ position: 'absolute' }}
              styles={{
                wrapper: isMobile ? { height: 'auto', maxHeight: '50vh' } : {},
                body: {
                  display: 'flex',
                  flexDirection: 'column',
                  maxWidth: !isMobile ? 375 : undefined,
                  overflow: 'hidden',
                  padding: '.5rem',
                  paddingTop: 0
                }
              }}
            >
              <Tabs
                tabBarExtraContent={
                  {
                    left: <Button size="small" type="text" icon={<CloseOutlined />}
                      onClick={() => setInfoPaneCollapsed(true)}
                      style={{ marginRight: '1rem' }}
                    />
                  }}
                items={[
                  {
                    key: 'Tile',
                    label: t('tab_tile'),
                    children: <div style={{ overflow: 'auto', maxHeight: isMobile ? 'calc(50vh - 100px)' : 'calc(100vh - 100px)' }}>
                      {selectedTile && <TileDescriptions selectedTile={selectedTile} world={worldPosition} />}
                    </div>
                  },
                  {
                    key: "World",
                    label: t('tab_world'),
                    children: <WorldPropertiesList worldProperties={worldProperties} playerMap={playerMap} maxHeight={isMobile ? 'calc(50vh - 100px)' : 'calc(100vh - 100px)'} />
                  },
                  {
                    key: "Spread",
                    label: t('tab_spread'),
                    children: <WorldSpread
                      worldProperties={worldProperties}
                      playerMap={playerMap}
                      tileCounts={world?.tileCounts}
                      solidBlockCount={world?._solidBlockCount as number | undefined}
                      maxHeight={isMobile ? 'calc(50vh - 100px)' : 'calc(100vh - 100px)'}
                    />
                  }
                ]} />
            </Drawer>
          </div>
          <Layout.Footer style={{ padding: 0 }}>
            <StatusBar selectedTile={hoveredTile} status={highlightStatus ?? status} isLoading={isWorldLoading || !!highlightStatus} world={worldPosition} worldLoadCount={worldLoadCount} />
          </Layout.Footer>
        </Layout>

        <BlockSelectorModal
          open={blocksModalOpen}
          onClose={(ok) => {
            setBlocksModalOpen(false);
            if (ok) {
              handleHighlightAll();
            } else {
              handleClearHighlight();
            }
          }}
          options={blockOptions}
          selectedValues={selectedBlocks}
          onSelectionChange={setSelectedBlocks}
        />

        {worldPickerOpen && (
          <WorldPickerModal
            open={worldPickerOpen}
            onClose={() => setWorldPickerOpen(false)}
            onWorldSelected={handleDirectoryWorldSelected}
            nativeReady={nativeReady} />
        )}

        <DirectoryPickerModal
          open={directoryPickerOpen}
          directoryFiles={directoryFiles}
          onClose={() => setDirectoryPickerOpen(false)}
          onWorldSelected={handleDirectoryWorldSelected}
        />

      </div>
    </AntApp>
  );
}
