// YouTube player state, playback time polling, and seekTo handler.
import { useEffect, useRef, useState, useCallback } from "react";

export function useYouTubePlayer(videoId) {
  const playerRef = useRef(null);
  const containerId = "yt-player-frame";
  const [currentTime, setCurrentTime] = useState(0);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!videoId) return;

    const initPlayer = () => {
      // The API swaps our div for an iframe with the same id; if that iframe is
      // still mounted we can reuse the player, otherwise build a fresh one.
      const mounted = document.getElementById(containerId)?.tagName === "IFRAME";
      if (mounted && playerRef.current && playerRef.current.loadVideoById) {
        playerRef.current.cueVideoById(videoId);
        return;
      }
      setCurrentTime(0);

      playerRef.current = new window.YT.Player(containerId, {
        videoId,
        playerVars: {
          autoplay: 0,
          modestbranding: 1,
          rel: 0,
        },
        events: {
          onReady: () => setIsReady(true),
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      if (!existingScript) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.body.appendChild(tag);
      }
      window.onYouTubeIframeAPIReady = initPlayer;
    }
  }, [videoId]);

  // Poll current playback second to highlight active transcript line & mind map node
  useEffect(() => {
    const interval = setInterval(() => {
      if (playerRef.current && typeof playerRef.current.getCurrentTime === "function") {
        setCurrentTime(Math.floor(playerRef.current.getCurrentTime()));
      }
    }, 500);
    return () => clearInterval(interval);
  }, []);

  const seekTo = useCallback((seconds) => {
    if (playerRef.current && typeof playerRef.current.seekTo === "function") {
      playerRef.current.seekTo(seconds, true);
      playerRef.current.playVideo();
      setCurrentTime(seconds);
    }
  }, []);

  return { containerId, currentTime, isReady, seekTo };
}