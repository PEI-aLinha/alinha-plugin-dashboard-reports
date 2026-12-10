package pt.alinha.dashboardreports.internal

import org.springframework.web.ErrorResponseException
import org.springframework.web.client.RestClientException

/**
 * The identity provider did not answer: its HTTP client failed ([RestClientException]), its time budget ran out or
 * it is misconfigured ([IllegalStateException]), or the core already turned it into a 503 ([ErrorResponseException]).
 * Anything else is a bug and answers 500.
 */
internal fun RuntimeException.isIdentityFailure() =
    this is RestClientException || this is ErrorResponseException || this is IllegalStateException
