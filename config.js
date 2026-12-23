const {exec} = require("child_process");
const util = require('util');
const fs = require('fs');

const execp = util.promisify(exec);


let BP = '/var/www/html/magento/';

function getBasePath(){
    console.log(this.BP);
}

async function getMagentoConfig(scope = this){

let magentoFonfigFile = scope.BP + "app/etc/env.php";

if (!fs.existsSync(magentoFonfigFile)) {
    throw new Error("Magento configuration file doesn't exist at " + scope.BP + "app/etc/env.php Try to change BP variable at your code");
}

const cmd = `php -r 'echo json_encode(include "${magentoFonfigFile}");'`; 
let result = await execp(cmd);
result = result.stdout;
//console.log(result);
return result;
}


async function getDBConfig(){
    //If BP was changed outside the module we need pass scope(this) of the functin to the child getMagentoConfig
    return JSON.parse(await getMagentoConfig(this)).db.connection.default;
}

// The same settings in the form that createSequelize() of config/db.js takes.
// PostGento is recognised by 'engine' => 'postgresql'; the port can be a part of the host ("db:5432").
async function getConnectionSettings(){
    const config = await getDBConfig.call(this);
    const [, host, port] = /^([^:\/]+):(\d+)$/.exec(config.host) || [null, config.host, config.port];
    return {
        driver: config.engine === 'postgresql' ? 'postgres' : 'mysql',
        host,
        port,
        database: config.dbname,
        user: config.username,
        password: config.password
    };
}

module.exports = {BP, getDBConfig, getConnectionSettings, getMagentoConfig, getBasePath}
