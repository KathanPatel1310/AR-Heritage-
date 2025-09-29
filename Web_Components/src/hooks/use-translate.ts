"use client";

import React from 'react';

type TranslationMap = Map<string, string>;

export function useTranslate() {
  const [isTranslating, setIsTranslating] = React.useState(false);
  const [currentLang, setCurrentLang] = React.useState<string | null>(null);
  const originalMapRef = React.useRef<TranslationMap>(new Map());
  const cacheRef = React.useRef<Record<string, string> | null>(null);

  const loadCache = React.useCallback((lang: string) => {
    try {
      const raw = localStorage.getItem(`translationCache_${lang}`);
      cacheRef.current = raw ? JSON.parse(raw) : {};
    } catch {
      cacheRef.current = {};
    }
  }, []);

  const saveCache = React.useCallback((lang: string) => {
    try {
      if (cacheRef.current) {
        localStorage.setItem(`translationCache_${lang}`, JSON.stringify(cacheRef.current));
      }
    } catch {
      // ignore quota errors
    }
  }, []);

  const isVisible = (el: Element) => {
    const rect = el.getBoundingClientRect();
    return rect.bottom > 0 && rect.right > 0 && rect.top < (window.innerHeight || 0) && rect.left < (window.innerWidth || 0);
  };

  const collectTextNodes = React.useCallback(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const text = node.textContent?.trim() || '';
        if (!text) return NodeFilter.FILTER_REJECT;
        // Skip script/style and code blocks
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        const tag = parent.tagName.toLowerCase();
        if (['script', 'style', 'code', 'pre'].includes(tag)) return NodeFilter.FILTER_REJECT;
        // Skip essential elements marked with data-no-translate or role attributes
        if (parent.closest('[data-no-translate="true"]')) return NodeFilter.FILTER_REJECT;
        if (parent.getAttribute('aria-hidden') === 'true') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    } as any);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      nodes.push(walker.currentNode as Text);
    }
    // Sort visible nodes first for fast-perceived updates
    nodes.sort((a, b) => {
      const av = a.parentElement ? (isVisible(a.parentElement) ? 0 : 1) : 1;
      const bv = b.parentElement ? (isVisible(b.parentElement) ? 0 : 1) : 1;
      return av - bv;
    });
    return nodes;
  }, []);

  const translatePage = React.useCallback(async (targetLanguage: string) => {
    setIsTranslating(true);
    try {
      const nodes = collectTextNodes();
      const originals: string[] = nodes.map(n => n.textContent || '');
      // Save originals once per session
      if (originalMapRef.current.size === 0) {
        nodes.forEach((n, i) => originalMapRef.current.set(`k${i}`, originals[i]));
      }
      // Load cache and apply instantly where available
      loadCache(targetLanguage);
      const cache = cacheRef.current || {};

      // Dedupe missing strings
      const uniqueMissing: string[] = [];
      const missingSet = new Set<string>();
      originals.forEach((text, i) => {
        const hit = cache[text];
        if (hit) {
          nodes[i].textContent = hit;
        } else if (!missingSet.has(text)) {
          missingSet.add(text);
          uniqueMissing.push(text);
        }
      });

      // If nothing missing, we are done instantly
      if (uniqueMissing.length === 0) {
        setCurrentLang(targetLanguage);
        return;
      }

      // Batch missing texts to reduce latency, run up to 3 requests in parallel
      const batchSize = 150;
      const batches: string[][] = [];
      for (let i = 0; i < uniqueMissing.length; i += batchSize) {
        batches.push(uniqueMissing.slice(i, i + batchSize));
      }

      const runBatch = async (texts: string[]) => {
        const res = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLanguage, texts }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || 'Translation failed');
        const translations: string[] = json.translations;
        texts.forEach((t, idx) => {
          cache[t] = translations[idx];
        });
        // Apply to nodes that had these originals
        originals.forEach((t, i) => {
          const translated = cache[t];
          if (translated) nodes[i].textContent = translated;
        });
        saveCache(targetLanguage);
      };

      // Limit concurrency to 3
      const concurrency = 3;
      let index = 0;
      const workers = new Array(Math.min(concurrency, batches.length)).fill(0).map(async () => {
        while (index < batches.length) {
          const myIndex = index++;
          await runBatch(batches[myIndex]);
        }
      });
      await Promise.all(workers);
      setCurrentLang(targetLanguage);
    } finally {
      setIsTranslating(false);
    }
  }, [collectTextNodes]);

  const restoreOriginal = React.useCallback(() => {
    const nodes = collectTextNodes();
    nodes.forEach((n, i) => {
      const key = `k${i}`;
      const original = originalMapRef.current.get(key);
      if (typeof original === 'string') n.textContent = original;
    });
    setCurrentLang(null);
  }, [collectTextNodes]);

  return { translatePage, restoreOriginal, isTranslating, currentLang };
}


