import React, { useEffect, useRef } from 'react';

const FILE_ICONS = {
  document: '📄',
  spreadsheet: '📊',
  presentation: '📽️',
  image: '🖼️',
  video: '🎬',
  audio: '🎵',
  code: '💻',
  archive: '📦',
  application: '⚙️',
  other: '📁'
};

function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function getParentPath(filePath) {
  const parts = filePath.split('/');
  // Remove filename and get last 2-3 directories
  parts.pop();
  const relevantParts = parts.slice(-3);
  return relevantParts.join('/');
}

function ResultItem({ result, isSelected, onClick }) {
  const { metadata, score } = result;
  const icon = FILE_ICONS[metadata.fileType] || FILE_ICONS.other;
  const parentPath = getParentPath(metadata.filePath);

  return (
    <div
      className={`result-item ${isSelected ? 'selected' : ''}`}
      onClick={onClick}
    >
      <div className="result-icon">{icon}</div>
      <div className="result-info">
        <div className="result-name">{metadata.fileName}</div>
        <div className="result-path">{parentPath}</div>
      </div>
      <div className="result-meta">
        <span className="result-type">{metadata.fileType}</span>
        <span className="result-size">{formatFileSize(metadata.size)}</span>
      </div>
    </div>
  );
}

function ResultsList({ results, selectedIndex, onSelect }) {
  const listRef = useRef(null);
  const selectedRef = useRef(null);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedRef.current) {
      selectedRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth'
      });
    }
  }, [selectedIndex]);

  return (
    <div className="results-list" ref={listRef}>
      {results.map((result, index) => (
        <div
          key={result.hash || index}
          ref={index === selectedIndex ? selectedRef : null}
        >
          <ResultItem
            result={result}
            isSelected={index === selectedIndex}
            onClick={() => onSelect(result, index)}
          />
        </div>
      ))}
    </div>
  );
}

export default ResultsList;
