'use strict';

var fs = require('fs');
var pdf = require('html-pdf');
var ejs = require('ejs');
var path = require('path');
const Promise = require('bluebird');
const QRCode = require('qrcode');

const dataImagenIne = fs.readFileSync(path.join(__dirname, 'logo-ine.png'), 'base64', 'utf8');

const data = fs.readFileSync(path.join(__dirname, 'logo.png'), 'base64', 'utf8');
const dataImagenIne22 = fs.readFileSync(path.join(__dirname, 'logoInstitucional.png'), 'base64', 'utf8');
const dataImagenCentenario = fs.readFileSync(path.join(__dirname, 'LOGO-BI.png'), 'base64', 'utf8');
const dataImagenLogoIne = fs.readFileSync(path.join(__dirname, 'logo_ine_2024.png'), 'base64', 'utf8');
// const dataImagenLogoIne1 = fs.readFileSync(path.join(__dirname, 'logo_ine.png'), 'base64', 'utf8');
const dataImagenQR = fs.readFileSync(path.join(__dirname, 'qr.png'), 'base64', 'utf8');


let options = {
    filename: 'test.pdf',
    format: 'Letter',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "1cm",
        "bottom": "0cm",
        "left": "1.5cm"
    },
    header: {
        "height": "2.4cm",
    },
    footer: {
        height: "1cm",
        contents: {
            default:
                `
                <div style="margin-left: 490px; text-align: center; font-size: 5px">Pág.{{page}}/{{pages}}</div>

        <!--  <div style="text-align: center; font-size: 8px; border-top: inset 2px black">
                Oficina Central La Paz<br>
                · Avenida José Carrasco N° 1391- Miraflores · Telf.: Piloto (591-2) 2222333 · Fax (591-2) 2222885 <br>
                · www.ine.gob.bo · @INEOficialBO · /ineboliviaoficial · ceninf@ine.gob.bo  
            </div>
            <div style="margin-left: 510px; text-align: center; font-size: 10px">Pág.{{page}}/{{pages}}</div> -->
            `
        }
    },
    "base": 'file:///D:'
};

let optionsList = {
    filename: 'test.pdf',
    format: 'Letter',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "2cm",
        "bottom": "1.5cm",
        "left": "2.17cm"
    },
    header: {
        "height": "4cm",
    },
    "base": 'file:///D:'
};

let options_caratulas = {
    filename: 'caratulas.pdf',
    format: 'A4',
    timeout: '100000',//milisegundos
    border: {
        "top": "0.85cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.5cm",
        "bottom": "0.85cm",
        "left": "1.5cm"
    },
    // header: {
    //     "height": "0cm",
    // },
    // footer: {
    //     height: "0cm",
    //     contents: {
    //         default:
    //             `
    //         `
    //     }
    // },
    "base": 'file:///D:'
};

let options_list_viviendas = {
    filename: 'caratulas.pdf',
    format: 'Letter',
    timeout: '100000',
    border: {
        "top": "0.70cm", // defaul is 0, units: mm, cm, in, px
        "right": "0.70cm",
        "bottom": "0.70cm",
        "left": "0.70cm"
    },
    header: {
        "height": "3.4cm",
    },

    "base": 'file:///D:'
};

let options_predios_viviendas = {
    filename: 'caratulas.pdf',
    format: 'Letter',
    timeout: '100000',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "1cm",
        "bottom": "1cm",
        "left": "1cm"
    },
    header: {
        "height": "1.8cm",
    },
    footer: {
        height: "0cm",
        contents: {
            default:
            `
            `
        }
    },
    "base": 'file:///D:'
};

let options_distribucion_transporte = {
    filename: 'test.pdf',
    format: 'Letter',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.5cm",
        "bottom": "1.5cm",
        "left": "2cm"
    },
    header: {
        "height": "2.3cm",
    },
    "base": 'file:///D:'
};

let options_distribucion_transporte_municipio = {
    filename: 'test.pdf',
    format: 'Legal',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.3cm",
        "bottom": "1.5cm",
        "left": "1.5cm"
    },
    header: {
        "height": "2.4cm",
    },
    "base": 'file:///D:'
};

let options_caratulas_mitades = {
    filename: 'caratulas.pdf',
    height: "14.9cm",
    width: "20.9cm",
    timeout: '900000',
    border: {
        "top": "0.70cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.5cm",
        "bottom": "0.70cm",
        "left": "1.5cm"
    },
    // header: {
    //     "height": "0cm",
    // },
    // footer: {
    //     height: "0cm",
    //     contents: {
    //         default:
    //             `
    //         `
    //     }
    // },
    "base": 'file:///D:'
};

let options_distribucion = {
    filename: 'caratulas.pdf',
    border: {
        "top": "1cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.5cm",
        "bottom": "0.70cm",
        "left": "1.5cm"
    },
    header: {
        "height": "1.3cm",
    },
    // footer: {
    //     height: "0cm",
    //     contents: {
    //         default:
    //             `
    //         `
    //     }
    // },
    "base": 'file:///D:'
};

let options_caratulas_entres = {
    timeout: '100000',
    filename: 'caratulas.pdf',
    height: "9.9cm",
    width: "20.9cm",
    border: {
        "top": "0.35cm", // defaul is 0, units: mm, cm, in, px
        "bottom": "0.35cm",
        "right": "1.5cm",
        "left": "1.5cm"
    },
    // header: {
    //     "height": "0cm",
    // },
    // footer: {
    //     height: "0cm",
    //     contents: {
    //         default:
    //             `
    //         `
    //     }
    // },
    "base": 'file:///D:'
};

let optionsCaratula = {
    filename: 'test.pdf',
    format: 'Letter',
    border: {
        "top": "0cm", // defaul is 0, units: mm, cm, in, px
        "right": "2cm",
        "bottom": "0cm",
        "left": "2.17cm"
    },
    header: {
        "height": "0cm",
    },
    footer: {
        height: "0cm",
    },
    "base": 'file:///D:'
};

let options_Cartel_logistica = {
    filename: 'cartel_logistica.pdf',
    height: "34cm",
    width: "22cm",
    border: {
        "top": "0.70cm", // defaul is 0, units: mm, cm, in, px
        "right": "1.5cm",
        "bottom": "0.70cm",
        "left": "1.5cm"
    },
    // header: {
    //     "height": "0cm",
    // },
    // footer: {
    //     height: "0cm",
    //     contents: {
    //         default:
    //             `
    //         `
    //     }
    // },
    "base": 'file:///D:'
};

async function generarReporte(ruta, datos, tipoFormato = 'portrait', nombreArchivo = '---') {

    /* QR */
    var ex = [];
    const opts = {
        errorCorrectionLevel: 'H',
        type: 'image/png',
        quality: 0.95,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#FFF',
        },
    }
    let fechaObj = new Date();
    let arrayMonth = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
    let fecha = fechaObj.getDate() + ' DE ' + arrayMonth[fechaObj.getMonth() + 1] + ' DE ' + fechaObj.getFullYear();
    let cleanQr = "";
    if (datos.qr) {
        let qrImage = await QRCode.toDataURL(`http://cpvcontrataciones.ine.gob.bo/#/verificador/${datos.qr}`, opts)
        switch (ruta) {
            case 'contrato_continuidad':
                cleanQr = qrImage.replace("data:image/png;base64,", "")
                break;
            default:
                break;
        }
    }

    var compiled = ejs.compile(fs.readFileSync(path.join(__dirname, '../reportes', ruta + '.html'), 'utf8'));
    var html = compiled({ ...datos, fecha, cleanQr, data, dataImagenIne, dataImagenIne22, dataImagenCentenario, dataImagenQR, dataImagenLogoIne, cantidadTotalPostulantesRequeridosLiteral: 3, cantidadTotalPostulantesRequeridos: 'sdf', num_vacancia: 3, gestion: 2022, listaJustificacion: [], listaFunciones: [], listaCursos: [], listaDocumentosPresentar: [] });
    let opcionesReporte;

    switch (ruta) {
        case 'distribucion_transporte_departamento':
            opcionesReporte = options_distribucion_transporte;
            break;
        case 'distribucion_transporte_municipio':
            opcionesReporte = options_distribucion_transporte_municipio;
            break;
        case 'list_viviendas':
            opcionesReporte = options_list_viviendas;
            break;
        case 'predios_vivienda':
            opcionesReporte = options_predios_viviendas;
            break;
        case 'sector':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'segmento':
            opcionesReporte = options_caratulas_entres;
            break;
        case 'municipio':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'area_cpv':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'zona':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'agente_censal_area':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'agente_censal_zona':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'material_adicional':
            opcionesReporte = options_caratulas_entres;
            break;
        case 'distribucion_cantidad':
            opcionesReporte = options_distribucion;
            break;
        case 'distribucion_departamento':
            opcionesReporte = options_distribucion;
            break;
        case 'Cartel_logistica':
            opcionesReporte = options_Cartel_logistica;
            break;
        default:
            opcionesReporte = options;
            break;
    }
    // if (ruta == 'sector' || ruta == 'segmento' || ruta =='municipio' || ruta == 'area_cpv' || ruta == 'zona') {
    //     // opcionesReporte = optionsCaratula;
    //     opcionesReporte = options_caratulas;
    // } else {
    //     opcionesReporte = options;
    // }

    opcionesReporte.orientation = tipoFormato;

    opcionesReporte.childProcessOptions = {
        env: {
            OPENSSL_CONF: '/dev/null',
        },
    };

    return new Promise(async (resolve, reject) => {
        await pdf.create(html, opcionesReporte).toBuffer(async (err, buffer) => {
            if (err) {
                console.log('salida--->>>>>>>>>>>>>' + err);
            } else {
                // await fs.writeFileSync('./backup_documentos_generados/' + nombreArchivo + '.pdf', buffer);
                resolve(buffer.toString('base64'));
            }
        });

        /**
         *         pdf.create(html, opcionesReporte).toFile('./businesscard.pdf', function(err, res) {
                    if (err) return console.log(err);
                    console.log(res); // { filename: '/app/businesscard.pdf' }
                 });
         */


    });
}



async function generarReporteEnServidor(ruta, datos, tipoFormato = 'portrait', nombreArchivo) {

    /* QR */
    var ex = [];
    const opts = {
        errorCorrectionLevel: 'H',
        type: 'image/png',
        quality: 0.95,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#FFF',
        },
    }
    let fechaObj = new Date();
    let arrayMonth = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
    let fecha = fechaObj.getDate() + ' DE ' + arrayMonth[fechaObj.getMonth() + 1] + ' DE ' + fechaObj.getFullYear();
    let cleanQr = "";
    if (datos.qr) {
        let qrImage = await QRCode.toDataURL(`http://cpvcontrataciones.ine.gob.bo/#/verificador/${datos.qr}`, opts)
        switch (ruta) {
            case 'contrato_continuidad':
                cleanQr = qrImage.replace("data:image/png;base64,", "")
                break;
            default:
                break;
        }
    }

    var compiled = ejs.compile(fs.readFileSync(path.join(__dirname, '../reportes', ruta + '.html'), 'utf8'));
    var html = compiled({ ...datos, fecha, cleanQr, data, dataImagenIne, dataImagenIne22, dataImagenCentenario, dataImagenQR, dataImagenLogoIne, cantidadTotalPostulantesRequeridosLiteral: 3, cantidadTotalPostulantesRequeridos: 'sdf', num_vacancia: 3, gestion: 2022, listaJustificacion: [], listaFunciones: [], listaCursos: [], listaDocumentosPresentar: [] });
    let opcionesReporte;

    switch (ruta) {
        case 'distribucion_transporte_departamento':
            opcionesReporte = options_distribucion_transporte;
            break;
        case 'distribucion_transporte_municipio':
            opcionesReporte = options_distribucion_transporte;
            break;
        case 'list_viviendas':
            opcionesReporte = options_list_viviendas;
            break;
        case 'sector':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'segmento':
            opcionesReporte = options_caratulas_entres;
            break;
        case 'municipio':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'area_cpv':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'zona':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'agente_censal_area':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'agente_censal_zona':
            opcionesReporte = options_caratulas_mitades;
            break;
        case 'material_adicional':
            opcionesReporte = options_caratulas_entres;
            break;
        case 'distribucion_cantidad':
            opcionesReporte = options_distribucion;
            break;
        case 'distribucion_departamento':
            opcionesReporte = options_distribucion;
            break;
        case 'Cartel_logistica':
            opcionesReporte = options_Cartel_logistica;
            break;
        default:
            opcionesReporte = options;
            break;
    }
    // if (ruta == 'sector' || ruta == 'segmento' || ruta =='municipio' || ruta == 'area_cpv' || ruta == 'zona') {
    //     // opcionesReporte = optionsCaratula;
    //     opcionesReporte = options_caratulas;
    // } else {
    //     opcionesReporte = options;
    // }

    opcionesReporte.orientation = tipoFormato;

    opcionesReporte.childProcessOptions = {
        env: {
            OPENSSL_CONF: '/dev/null',
        },
    };

    return new Promise(async (resolve, reject) => {
        await pdf.create(html, opcionesReporte).toFile('./downloads/' + nombreArchivo, function(err, res) {
            if (err) return console.log(err);
                console.log(res); // { filename: '/app/businesscard.pdf' }
         });
    });
}




async function generarReporteHorizontal(ruta, datos, tipoFormato, nombreArchivo = '---') {

    /* QR */
    var ex = [];
    const opts = {
        errorCorrectionLevel: 'H',
        type: 'image/png',
        quality: 0.95,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#FFF',
        },
    }
    let fechaObj = new Date();
    let arrayMonth = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
    let fecha = fechaObj.getDate() + ' DE ' + arrayMonth[fechaObj.getMonth() + 1] + ' DE ' + fechaObj.getFullYear();
    let cleanQr = "";


    var compiled = ejs.compile(fs.readFileSync(path.join(__dirname, '../reportes', ruta + '.html'), 'utf8'));
    var html = compiled({ ...datos, fecha, cleanQr, data, dataImagenIne, dataImagenIne22, dataImagenCentenario, dataImagenQR, dataImagenLogoIne, cantidadTotalPostulantesRequeridosLiteral: 3, cantidadTotalPostulantesRequeridos: 'sdf', num_vacancia: 3, gestion: 2022, listaJustificacion: [], listaFunciones: [], listaCursos: [], listaDocumentosPresentar: [] });
    let opcionesReporte;
    opcionesReporte = options_list_viviendas;
    opcionesReporte.orientation = tipoFormato;

    opcionesReporte.childProcessOptions = {
        env: {
            OPENSSL_CONF: '/dev/null',
        },
    };

    return new Promise(async (resolve, reject) => {
        await pdf.create(html, opcionesReporte).toBuffer(async (err, buffer) => {
            if (err) {
                console.log('salida--->>>>>>>>>>>>>' + err);
            } else {
                // await fs.writeFileSync('./backup_documentos_generados/' + nombreArchivo + '.pdf', buffer);
                resolve(buffer.toString('base64'));
            }
        });
    });
}

function generateQrCodeAsync(data) {
    const opts = {
        text: "https://jindo.dev.naver.com/collie",
        errorCorrectionLevel: 'H',
        type: 'image/png',
        quality: 0.95,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#FFF',
        },
    }
    return new Promise((resolve, reject) => {
        QRCode.toDataURL(data, opts).then((url) => {
            //let cleanQr2 = url.replace("data:image/png;base64,", "");
            resolve(url.replace("data:image/png;base64,", ""));
        }).catch((err) => {
            reject(err);
        });
    });
};


module.exports = {
    generarReporte,
    generarReporteEnServidor,
    generateQrCodeAsync,
    generarReporteHorizontal
}
