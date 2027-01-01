/** Explains the marks that tell the three authors on the page apart. */
export function VoiceKey() {
  return (
    <ul className="voice-key" aria-label="Who wrote what">
      <li className="client">The client&rsquo;s words</li>
      <li className="ai">AI reading</li>
      <li className="you">Your records and edits</li>
    </ul>
  );
}
