import React from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import ChangelogDiff from '../components/ChangelogDiff';

export default function ComparePage(): React.JSX.Element {
  return (
    <Layout
      title="Compare OTA Changelogs"
      description="Compare Nothing OS OTA changelogs side by side and inspect each device build timeline."
    >
      <main className="container" style={{ paddingTop: '2rem', paddingBottom: '4rem' }}>
        <header style={{ marginBottom: '1.5rem' }}>
          <h1 style={{ fontFamily: 'var(--f-headline)', fontWeight: 400, marginBottom: '0.5rem' }}>
            Compare OTA Changelogs
          </h1>
          <p style={{ margin: 0, color: 'var(--ifm-color-emphasis-700)' }}>
            Inspect build timelines, version jumps, and line-level changelog differences across Nothing OS releases.{' '}
            <Link to="/docs/firmware">Open firmware downloads</Link>
          </p>
        </header>
        <ChangelogDiff />
      </main>
    </Layout>
  );
}
