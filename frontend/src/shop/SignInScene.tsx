import storefront from '../assets/storefront.webp'

export function SignInScene() {
  return (
    <div className="shop-scene" aria-hidden="true">
      <div className="sky">
        <div className="sun" />
        <i className="cloud c1" />
        <i className="cloud c2" />
        <i className="cloud c3" />
        <i className="cloud c4" />
        <svg className="swifts" viewBox="0 0 114 54" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 26q10 -3 16 6q1 -11 15 -14" />
            <path d="M52 9q9 -1 13 5q3 -9 13 -11" />
            <path d="M73 39q7 -1 11 5q2 -7 11 -10" />
          </g>
        </svg>
        <div className="horizon" />
        <div className="ground" />
        <svg
          className="pavement"
          viewBox="0 0 1440 200"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path fill="#fde6c8" d="M0 28C480 39 845 8 1440 27V200H0Z" />
          <path fill="#fff0d6" d="M0 60C466 22 1210 62 1440 36V200H0Z" />
          <path fill="#ffe3bc" d="M0 72Q674 63 1440 55L1440 200H0Z" />
          <path fill="#ffeccc" d="M0 71Q874 36 1440 57V200H0Z" />
          <path
            d="M0 98Q655 68 1440 86M0 165Q822 125 1440 130M120 30L-80 200M317 30L160 200M530 29L411 200M748 30L720 200M980 30L1060 200M1176 30L1390 200M1345 30L1500 140"
            stroke="#e7b183"
            strokeWidth="2"
            opacity=".25"
          />
          <path
            d="M0 101Q655 71 1440 89M0 168Q822 128 1440 133"
            stroke="#fffcde"
            strokeWidth="3"
            opacity=".9"
          />
        </svg>
        <svg className="flight" viewBox="0 0 310 159" fill="none" aria-hidden="true">
          <path
            d="M4 153C53 92 160 140 147 89C136 44 60 123 176 99C204 93 223 63 240 48"
            stroke="#7aa3b3"
            strokeLinecap="round"
            strokeDasharray="5 8"
            strokeWidth="2.2"
          />
          <g className="jet">
            <g transform="translate(231 3) rotate(5 35 33)">
              <path d="M2 28 72 1 47 60 31 39 17 48Z" fill="#e3622e" />
              <path d="M1 28 72 1 25 36Z" fill="#fff" />
              <path d="M17 48 25 36 72 1 30 40Z" fill="#fcb37f" />
              <path d="M31 39 72 1 47 60Z" fill="#ff8354" />
              <path d="M25 36 17 48 21 34Z" fill="#d3521e" />
            </g>
          </g>
        </svg>
      </div>
      <div className="street" />
      <img
        className="storefront"
        alt=""
        width="1440"
        height="1257"
        src={storefront}
        fetchPriority="high"
      />
    </div>
  )
}
