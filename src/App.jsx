import React, { useState, useEffect, useRef, useCallback } from 'react';
import SearchBar from './components/SearchBar';
import ResultsList from './components/ResultsList';
import './styles/spotlight.css';

function App() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [ipcReady, setIpcReady] = useState(!!window.electronAPI);
  const [indexStatus, setIndexStatus] = useState({
    isIndexing: true,
    total: 0,
    indexed: 0,
    stage: 'initializing'
  });
  const searchInputRef = useRef(null);

  // Focus search input when window is shown
  useEffect(() => {
    setIpcReady(!!window.electronAPI);
    window.electronAPI?.log('[ui] renderer ready, ipc:', !!window.electronAPI);
    const cleanup = window.electronAPI?.onWindowShown(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });

    // Also focus on initial load
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);

    return cleanup;
  }, []);

  // Clear search when window is hidden
  useEffect(() => {
    const cleanup = window.electronAPI?.onWindowHidden(() => {
      setQuery('');
      setResults([]);
      setSelectedIndex(0);
    });
    return cleanup;
  }, []);

  // Listen for index progress
  useEffect(() => {
    const cleanup = window.electronAPI?.onIndexProgress((status) => {
      setIndexStatus(status);
    });
    return cleanup;
  }, []);

  // Resize window when results change
  useEffect(() => {
    window.electronAPI?.resizeWindow(results.length > 0, results.length);
  }, [results.length]);

  // Search when query changes
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }

    const search = async () => {
      console.log('[ui] search start:', query);
      window.electronAPI?.log('[ui] search start:', query);
      setIsLoading(true);
      try {
        const searchResults = await window.electronAPI?.searchFiles(query);
        setResults(searchResults || []);
        setSelectedIndex(0);
        console.log('[ui] search done:', (searchResults || []).length);
        window.electronAPI?.log('[ui] search done:', (searchResults || []).length);
      } catch (error) {
        console.error('Search error:', error);
        window.electronAPI?.log('[ui] search error:', error?.message || error);
        setResults([]);
      }
      setIsLoading(false);
    };

    const debounceTimer = setTimeout(search, 200);
    return () => clearTimeout(debounceTimer);
  }, [query]);

  // Keyboard navigation
  const handleKeyDown = useCallback((e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(i => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      const selected = results[selectedIndex];
      if (selected?.metadata?.filePath) {
        if (e.metaKey || e.ctrlKey) {
          window.electronAPI?.openFileDirectly(selected.metadata.filePath);
        } else {
          window.electronAPI?.openFile(selected.metadata.filePath);
        }
        window.electronAPI?.hideWindow();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        setQuery('');
        setResults([]);
      } else {
        window.electronAPI?.hideWindow();
      }
    }
  }, [results, selectedIndex, query]);

  // Handle result click
  const handleResultClick = (result, index) => {
    setSelectedIndex(index);
    if (result?.metadata?.filePath) {
      window.electronAPI?.openFile(result.metadata.filePath);
      window.electronAPI?.hideWindow();
    }
  };

  const isIndexing = indexStatus.isIndexing && indexStatus.total > 0 && indexStatus.indexed < indexStatus.total;
  const indexPercent = indexStatus.total > 0 ? Math.round((indexStatus.indexed / indexStatus.total) * 100) : 0;
  const isInitializing = indexStatus.stage === 'initializing';

  // Focus input on container click
  const handleContainerClick = () => {
    searchInputRef.current?.focus();
  };

  const handleQueryChange = (value) => {
    console.log('[ui] query change:', value);
    window.electronAPI?.log('[ui] query change:', value);
    setQuery(value);
  };

  return (
    <div className="spotlight-container" onKeyDown={handleKeyDown} onClick={handleContainerClick}>
      <div className="spotlight-window">
        {!ipcReady && (
          <div className="no-results">
            IPC not connected. Preload likely failed to load.
          </div>
        )}
        <SearchBar
          ref={searchInputRef}
          value={query}
          onChange={handleQueryChange}
          isLoading={isLoading}
          placeholder={isIndexing ? `Search... (${indexPercent}% indexed)` : 'Search files...'}
          disabled={false}
        />

        {results.length > 0 && (
          <>
            <ResultsList
              results={results}
              selectedIndex={selectedIndex}
              onSelect={handleResultClick}
            />
            <div className="keyboard-hints">
              <span><kbd>↑↓</kbd> Navigate</span>
              <span><kbd>↵</kbd> Reveal</span>
              <span><kbd>⌘↵</kbd> Open</span>
              <span><kbd>esc</kbd> Close</span>
            </div>
          </>
        )}

        {query && !isLoading && results.length === 0 && !isInitializing && (
          <div className="no-results">
            No files found
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
