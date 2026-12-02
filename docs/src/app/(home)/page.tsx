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
            Use the same SQLite implementation and TypeScript API in React
            Native and NitroUI. Run synchronous queries for immediate results or
            asynchronous queries to keep longer work off the JavaScript thread.
            Choose your runtime to check platform support and setup
            requirements.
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
          href="/docs/nitro-ui"
          className="home-link"
        >
          <span className="home-link-number">NitroUI</span>
          <span className="home-link-title">
            Set up the private preview <ArrowIcon />
          </span>
          <span className="home-link-description">
            Use the pinned SDK, prepare the local adapter, and register it with
            the host.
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
            Use the React Native reference for shared methods, and check the
            runtime guide for differences.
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
            Use Drizzle, TypeORM, MikroORM, or Kysely with the SQLite adapter
            for your host.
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
