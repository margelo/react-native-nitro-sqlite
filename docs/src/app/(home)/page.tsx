import Link from 'next/link'
import { DatabaseIllustration } from './DatabaseIllustration'

export default function HomePage() {
  return (
    <main className="home-main">
      <div
        className="home-grid"
        aria-hidden="true"
      />
      <section
        className="hero"
        aria-labelledby="hero-title"
      >
        <div className="hero-copy">
          <p className="eyebrow">NitroSQLite by Margelo</p>
          <h1 id="hero-title">
            SQLite for
            <br />
            <span>Nitro apps.</span>
          </h1>
          <p className="hero-description">
            Use SQLite in React Native on iOS, Android, macOS, and visionOS. Run
            synchronous queries for immediate results or asynchronous queries to
            keep longer work off the JavaScript thread. NitroUI support is
            available in the 11.0 alpha.
          </p>
          <div className="hero-actions">
            <Link
              className="button button-primary"
              href="/docs/supported-platforms"
            >
              Supported platforms <ArrowIcon />
            </Link>
            <Link
              className="button button-secondary"
              href="/api"
            >
              API reference <ArrowIcon />
            </Link>
          </div>
        </div>
        <DatabaseIllustration />
      </section>
      <section
        className="home-links"
        aria-label="Explore NitroSQLite"
      >
        <Link
          href="/docs/react-native"
          className="home-link"
        >
          <span className="home-link-number">React Native</span>
          <span className="home-link-title">
            Set up React Native <ArrowIcon />
          </span>
          <span className="home-link-description">
            Install the React Native package, configure the native app, and run
            a query.
          </span>
        </Link>
        <Link
          href="/docs/11.0-alpha/nitro-ui"
          className="home-link"
        >
          <span className="home-link-number">NitroUI</span>
          <span className="home-link-title">
            Try the 11.0 alpha <ArrowIcon />
          </span>
          <span className="home-link-description">
            NitroUI support is first available in the 11.0.0 alpha. Install the
            nitro-sqlite package and run a query.
          </span>
        </Link>
        <Link
          href="/api"
          className="home-link"
        >
          <span className="home-link-number">API reference</span>
          <span className="home-link-title">
            Explore the SQLite API <ArrowIcon />
          </span>
          <span className="home-link-description">
            Look up connection methods, query results, transactions, and error
            types.
          </span>
        </Link>
        <Link
          href="/docs/integrations/orms"
          className="home-link"
        >
          <span className="home-link-number">ORMs and query builders</span>
          <span className="home-link-title">
            Choose a database integration <ArrowIcon />
          </span>
          <span className="home-link-description">
            Use Drizzle, TypeORM, MikroORM, or Kysely with Nitro SQLite in React
            Native.
          </span>
        </Link>
      </section>
    </main>
  )
}

function ArrowIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
    >
      <path
        d="M4 10h11m-4-4 4 4-4 4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
