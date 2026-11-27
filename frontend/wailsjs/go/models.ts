export namespace main {
	
	export class FolderInfo {
	    name: string;
	    path: string;
	    rel: string;
	
	    static createFrom(source: any = {}) {
	        return new FolderInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.rel = source["rel"];
	    }
	}
	export class MarkdownFile {
	    name: string;
	    path: string;
	    rel: string;
	
	    static createFrom(source: any = {}) {
	        return new MarkdownFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.rel = source["rel"];
	    }
	}

}

