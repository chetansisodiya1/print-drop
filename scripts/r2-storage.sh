# Load only plain settings. This file runs in a backend or diagnostic subshell.
# Never source a credentials file received from another account.
load_printdrop_r2() {
  local file=.local/r2.env line name value seen=' '
  if [[ ! -f "$file" || -L "$file" ]]; then
    echo "Run ./scripts/init-local.sh and fill in .local/r2.env for R2." >&2
    return 1
  fi
  # Do not fall back to the SeaweedFS keys, or to a different account in the shell.
  unset S3_ACCESS_KEY S3_SECRET_KEY S3_ENDPOINT
  S3_BUCKET=printdrop-files
  S3_REGION=auto
  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    [[ -n "$line" && "$line" != '#'* ]] || continue
    name=${line%%=*}
    value=${line#*=}
    if [[ "$line" != *=* || "$seen" == *" $name "* || "$value" == *[[:space:]]* ]]; then
      echo "Use one plain NAME=value per line in .local/r2.env." >&2
      return 1
    fi
    case "$name" in
      S3_ENDPOINT|S3_REGION|S3_BUCKET|S3_ACCESS_KEY|S3_SECRET_KEY) ;;
      PRINTDROP_STORAGE_BYTES|PRINTDROP_CLASS_A|PRINTDROP_CLASS_B)
        if [[ ! "$value" =~ ^[1-9][0-9]{1,10}$ ||
              ( "$name" == PRINTDROP_STORAGE_BYTES && "$value" -gt 10000000000 ) ||
              ( "$name" == PRINTDROP_CLASS_A && "$value" -gt 1000000 ) ||
              ( "$name" == PRINTDROP_CLASS_B && "$value" -gt 10000000 ) ]]; then
          echo "Check $name in .local/r2.env." >&2
          return 1
        fi ;;
      PRINTDROP_BILLING_DAY)
        if [[ ! "$value" =~ ^([1-9]|[12][0-9]|3[01])$ ]]; then
          echo "PRINTDROP_BILLING_DAY must be between 1 and 31." >&2
          return 1
        fi ;;
      PRINTDROP_STORAGE_ADMIN)
        if [[ -n "$value" && ! "$value" =~ ^[a-zA-Z0-9_-]{1,255}$ ]]; then
          echo "Check PRINTDROP_STORAGE_ADMIN in .local/r2.env." >&2
          return 1
        fi ;;
      PRINTDROP_UPLOADS_PAUSED)
        if [[ "$value" != true && "$value" != false ]]; then
          echo "PRINTDROP_UPLOADS_PAUSED must be true or false." >&2
          return 1
        fi ;;
      *)
        echo "Unexpected field in .local/r2.env. Use the template in docs/r2.env.example." >&2
        return 1 ;;
    esac
    seen+="$name "
    export "$name=$value"
  done < "$file"
  if [[ ! "${S3_ENDPOINT:-}" =~ ^https://[a-f0-9]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$ ||
        "$S3_REGION" != auto || ! "$S3_BUCKET" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ||
        ! "${S3_ACCESS_KEY:-}" =~ ^[a-zA-Z0-9_-]{16,128}$ ]]; then
    echo "Check the R2 S3 endpoint, region auto, private bucket and scoped credentials in .local/r2.env." >&2
    return 1
  fi
  # The R2 dashboard's S3 secret is a 64-character hex value. Catch partial
  # copies here, before starting MySQL or sending a signed request to R2.
  if [[ ! "${S3_SECRET_KEY:-}" =~ ^[0-9a-fA-F]{64}$ ]]; then
    echo "Check S3_SECRET_KEY in .local/r2.env. Copy the complete 64-character R2 Secret Access Key, not the Token Value." >&2
    return 1
  fi
  export S3_REGION S3_BUCKET
}
