const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 4000;
const pixTransacoes = new Map();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
    res.json({
        status: 'ok',
        service: 'nimble-payments-api',
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    });
});

app.post('/api/pagamentos/cartao', (req, res) => {
    const payload = req.body || {};
    const erros = validarDadosCartao(payload);
    if (erros.length) {
        return res.status(422).json({
            status: 'recusado',
            message: 'Não foi possível validar os dados do cartão.',
            errors: erros
        });
    }

    const brand = identificarBandeira(payload.cardNumber);
    const riskScore = calcularScore(payload.cardNumber, payload.amount);
    const aprovado = riskScore < 80;

    return res.json({
        status: aprovado ? 'pago' : 'recusado',
        approved: aprovado,
        authorizationCode: aprovado ? gerarCodigoAutorizacao() : null,
        brand,
        last4: payload.cardNumber.slice(-4),
        riskScore,
        installments: payload.installments || 1,
        message: aprovado
            ? 'Pagamento autorizado pelo emissor.'
            : 'Pagamento recusado pela análise de risco.'
    });
});

app.post('/api/pagamentos/pix', (req, res) => {
    const payload = req.body || {};
    const { valido, erro, tipo } = validarChavePix(payload.keyType, payload.keyValue);
    if (!valido) {
        return res.status(422).json({
            status: 'recusado',
            message: erro || 'Chave PIX inválida.'
        });
    }

    const amount = Number(payload.amount || 0);
    if (!amount || amount <= 0) {
        return res.status(422).json({
            status: 'recusado',
            message: 'Valor inválido para geração do PIX.'
        });
    }

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const pixCode = gerarCodigoPix(payload.keyValue, amount);
    const transactionId = gerarIdTransacao();

    pixTransacoes.set(transactionId, {
        keyType: tipo,
        keyValue: payload.keyValue,
        amount,
        pixCode,
        expiresAt,
        status: 'pendente'
    });

    return res.json({
        status: 'pendente',
        transactionId,
        validKey: true,
        keyType: tipo,
        pixCode,
        copyAndPaste: pixCode,
        expiresAt: expiresAt.toISOString(),
        message: 'QR Code gerado. Aguardando pagamento.'
    });
});

app.post('/api/pagamentos/pix/confirmar', (req, res) => {
    const { transactionId } = req.body || {};
    if (!transactionId || !pixTransacoes.has(transactionId)) {
        return res.status(404).json({
            status: 'nao_encontrado',
            message: 'Transação PIX não localizada.'
        });
    }

    const registro = pixTransacoes.get(transactionId);
    if (new Date(registro.expiresAt) < new Date()) {
        pixTransacoes.delete(transactionId);
        return res.status(410).json({
            status: 'expirado',
            message: 'Transação PIX expirada. Gere um novo QR Code.'
        });
    }

    registro.status = 'pago';
    pixTransacoes.set(transactionId, registro);

    return res.json({
        status: 'pago',
        authorizationCode: `PIX-${transactionId.slice(-6).toUpperCase()}`,
        pixCode: registro.pixCode,
        amount: registro.amount,
        message: 'Pagamento PIX confirmado com sucesso.'
    });
});

app.use((err, _req, res, _next) => {
    console.error('[Payments API] erro inesperado', err);
    res.status(500).json({
        status: 'erro',
        message: 'Ocorreu um erro inesperado na API de pagamentos.'
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Payments API ouvindo em http://localhost:${PORT}`);
});

function validarDadosCartao(payload) {
    const erros = [];
    const numero = (payload.cardNumber || '').replace(/\s+/g, '');
    const nome = (payload.holderName || '').trim();
    const validade = payload.expiration || '';
    const cvv = (payload.cvv || '').trim();
    const amount = Number(payload.amount || 0);

    if (!numero || !/^\d{13,19}$/.test(numero) || !luhn(numero)) {
        erros.push('Número do cartão inválido.');
    }
    if (!nome) {
        erros.push('Nome impresso obrigatório.');
    }
    if (!/^(0[1-9]|1[0-2])\/?([0-9]{2})$/.test(validade) || cartaoVencido(validade)) {
        erros.push('Validade inválida ou cartão vencido.');
    }
    if (!/^\d{3,4}$/.test(cvv)) {
        erros.push('CVV inválido.');
    }
    if (!amount || amount <= 0) {
        erros.push('Valor da transação inválido.');
    }
    return erros;
}

function identificarBandeira(numero) {
    if (/^4\d{12,18}$/.test(numero)) return 'visa';
    if (/^5[1-5]\d{14}$/.test(numero) || /^2(2[2-9]|[3-7]\d)\d{12}$/.test(numero)) return 'mastercard';
    if (/^3[47]\d{13}$/.test(numero)) return 'amex';
    if (/^6(011|5\d{2})\d{12}$/.test(numero)) return 'discover';
    return 'desconhecida';
}

function calcularScore(numero, amount) {
    const base = parseInt(numero.slice(-2), 10) || 50;
    const variacao = Math.min(40, Math.max(10, amount / 100));
    return Math.min(99, base + variacao);
}

function gerarCodigoAutorizacao() {
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `NIMBLE-${random}`;
}

function gerarIdTransacao() {
    return cryptoRandom() + cryptoRandom();
}

function cryptoRandom() {
    return Math.random().toString(36).substring(2, 10);
}

function cartaoVencido(validade) {
    const [mes, ano] = validade.split('/');
    const expiracao = new Date(`20${ano}`, Number(mes), 0);
    const agora = new Date();
    return expiracao < agora;
}

function luhn(numero) {
    let soma = 0;
    let deveDobrar = false;
    for (let i = numero.length - 1; i >= 0; i -= 1) {
        let digito = parseInt(numero.charAt(i), 10);
        if (deveDobrar) {
            digito *= 2;
            if (digito > 9) digito -= 9;
        }
        soma += digito;
        deveDobrar = !deveDobrar;
    }
    return soma % 10 === 0;
}

function validarChavePix(tipo, valor) {
    const chave = (valor || '').trim();
    if (!chave) return { valido: false, erro: 'Informe a chave PIX.' };

    if (!tipo || tipo === 'auto') {
        tipo = detectarTipoPix(chave);
    }

    const validadores = {
        email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        cpf: /^\d{11}$/,
        cnpj: /^\d{14}$/,
        telefone: /^\+?\d{11,13}$/,
        aleatoria: /^[a-zA-Z0-9-]{10,36}$/
    };

    const regex = validadores[tipo];
    if (!regex || !regex.test(chave)) {
        return { valido: false, erro: `Chave ${tipo || 'informada'} inválida.` };
    }

    return { valido: true, tipo };
}

function detectarTipoPix(chave) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(chave)) return 'email';
    if (/^\d{11}$/.test(chave)) return 'cpf';
    if (/^\d{14}$/.test(chave)) return 'cnpj';
    if (/^\+?\d{11,13}$/.test(chave)) return 'telefone';
    return 'aleatoria';
}

function gerarCodigoPix(chave, amount) {
    const referencia = Math.random().toString(36).substring(2, 10).toUpperCase();
    const valorFormatado = amount.toFixed(2).replace('.', '');
    return `00020126580014BR.GOV.BCB.PIX0136${chave.padEnd(36, '0')}520400005303986540${valorFormatado}5802BR5920NIMBLE DELIVERY6014SAO PAULO62070503***6304${referencia}`;
}

