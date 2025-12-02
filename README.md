# Nimble Payments API

API Node/Express simples utilizada para validar pagamentos de cartão de crédito e PIX no projeto Nimble.

## Como executar

```bash
cd api
npm install
npm run dev   # inicia em modo desenvolvimento na porta 4000
# ou
npm start     # inicia em produção
```

Por padrão a API escuta em `http://localhost:4000`. Altere a variável `PORT` para mudar a porta.

## Endpoints

### `POST /api/pagamentos/cartao`

Valida dados do cartão e simula a autorização.

Request body:

```json
{
  "cardNumber": "4111111111111111",
  "holderName": "Cliente Nimble",
  "expiration": "12/27",
  "cvv": "123",
  "amount": 199.9,
  "installments": 1
}
```

Response:

```json
{
  "status": "pago",
  "approved": true,
  "authorizationCode": "NIMBLE-ABC123",
  "brand": "visa",
  "last4": "1111",
  "riskScore": 42,
  "message": "Pagamento autorizado pelo emissor."
}
```

### `POST /api/pagamentos/pix`

Valida a chave PIX e gera um QR Code/código “copia e cola”, retornando o `transactionId`.

Request body:

```json
{
  "keyType": "email",
  "keyValue": "cliente@nimble.com",
  "amount": 199.9,
  "payerName": "Cliente Nimble"
}
```

Response:

```json
{
  "status": "pendente",
  "transactionId": "abc123",
  "validKey": true,
  "keyType": "email",
  "pixCode": "00020126...",
  "expiresAt": "2025-01-01T12:00:00.000Z"
}
```

### `POST /api/pagamentos/pix/confirmar`

Confirma o pagamento usando o `transactionId` gerado anteriormente.

Request body:

```json
{
  "transactionId": "abc123"
}
```

Response:

```json
{
  "status": "pago",
  "authorizationCode": "PIX-ABC123",
  "message": "Pagamento PIX confirmado com sucesso."
}
```

## Integração no front-end

No front a URL base pode ser configurada expondo `window.NIMBLE_PAYMENTS_API_URL`. Se nada for informado, o script usa `http://localhost:4000`.

